import { formatAmount } from './local-tools.js';
import { bytesToHex } from '@noble/hashes/utils';
import { verifyPersonalSignature } from './wallet-signature.js';
import { assertWalletContext } from './wallet-context.js';

const registrar = '0x18918563bf8876db7951321ee5ef7318d8685706';
const pricing = '0xdebbc5932516c6fc083b2f2b8aad823402f148b5';
const treasury = '0x36d65a0c504ff318be9ee6c04531d2ebc8217906';
const word = value => BigInt(value).toString(16).padStart(64, '0');

const registrationLookup = wallet => '0x38463969' + word(wallet);
const pendingKey = wallet => ['nulladit-registration', 324, registrar, wallet.toLowerCase()].join(':');
const transactionHash = /^0x[0-9a-f]{64}$/i;

export function savedRegistrationHash(wallet) {
  try {
    const hash = localStorage.getItem(pendingKey(wallet));
    return transactionHash.test(hash ?? '') ? hash : null;
  } catch {
    return null;
  }
}

export function clearSavedRegistrationHash(wallet) {
  try { localStorage.removeItem(pendingKey(wallet)); } catch {}
}

export async function verifySavedRegistrationWallet(provider, wallet) {
  const message = [
    'NULLADIT — View saved registration',
    'Sign to show this wallet’s saved registration in this tab.',
    'This signature does not submit a transaction or authorize a payment.',
    `Site: ${location.origin}`,
    `Wallet: ${wallet}`,
    `Request ID: ${bytesToHex(crypto.getRandomValues(new Uint8Array(32)))}`,
  ].join('\n');
  await assertWalletContext(provider, wallet);
  const signature = await provider.request({ method: 'personal_sign', params: [message, wallet] });
  await assertWalletContext(provider, wallet);
  verifyPersonalSignature(message, signature, wallet);
}

export async function hasNetworkRegistration(provider, wallet, block = 'latest') {
  if (Number(await provider.request({method: 'eth_chainId'})) !== 324) throw Error('Switch to ZKsync Era.');
  const value = await provider.request({method: 'eth_call', params: [
    {to: registrar, data: registrationLookup(wallet)}, block
  ]});
  if (!/^0x[0-9a-f]{64}$/i.test(value)) throw Error('Registration status unavailable.');
  return BigInt(value) !== 0n;
}

export async function registrationReceiptStatus(provider, wallet, hash, { onIncluded } = {}) {
  if (Number(await provider.request({ method: 'eth_chainId' })) !== 324) throw Error('Switch to ZKsync Era.');
  const receipt = await provider.request({ method: 'eth_getTransactionReceipt', params: [hash] });
  if (!receipt) return 'pending';
  if (receipt.transactionHash?.toLowerCase() !== hash.toLowerCase() ||
      receipt.from?.toLowerCase() !== wallet.toLowerCase() ||
      receipt.to?.toLowerCase() !== registrar ||
      !/^0x[0-9a-f]+$/i.test(receipt.blockNumber ?? '') ||
      !['0x0', '0x1'].includes(receipt.status)) {
    throw Error('Registration receipt could not be verified.');
  }
  if (receipt.status === '0x1') onIncluded?.();
  const finalized = await provider.request({ method: 'eth_getBlockByNumber', params: ['finalized', false] });
  if (!/^0x[0-9a-f]+$/i.test(finalized?.number ?? '')) throw Error('Finality status unavailable.');
  if (BigInt(finalized.number) < BigInt(receipt.blockNumber)) {
    return receipt.status === '0x1' ? 'included' : 'pending';
  }
  if (receipt.status === '0x0') return 'failed';
  if (!await hasNetworkRegistration(provider, wallet, finalized.number)) {
    throw Error('Finalized registration record unavailable.');
  }
  return 'confirmed';
}

export async function registerOnEra(provider, wallet, confirmQuote, signal) {
  async function checkWallet() {
    signal?.throwIfAborted();
    await assertWalletContext(provider, wallet);
    signal?.throwIfAborted();
  }
  async function read(to, data, block = 'latest') {
    const result = await provider.request({method:'eth_call', params:[{to, data}, block]});
    if (!/^0x[0-9a-f]{64}$/i.test(result)) throw Error('Registration contract unavailable.');
    return BigInt(result);
  }
  await checkWallet();
  const [registrarCode, pricingCode] = await Promise.all([
    provider.request({method:'eth_getCode', params:[registrar,'latest']}),
    provider.request({method:'eth_getCode', params:[pricing,'latest']}),
  ]);
  if (!registrarCode || registrarCode === '0x' || !pricingCode || pricingCode === '0x') {
    throw Error('Pinned registration contracts are not deployed on this network.');
  }
  if (await read(registrar,'0x7ce91411') !== BigInt(pricing) ||
      await read(registrar,'0x61d027b3') !== BigInt(treasury) ||
      await read(pricing,'0x4ce27318') !== 10n) {
    throw Error('Registration contract or payout address does not match the published configuration.');
  }
  const lookup = registrationLookup(wallet);
  const key = pendingKey(wallet);
  const pending = savedRegistrationHash(wallet);
  if (await read(registrar,lookup)) {
    if (!await read(registrar,lookup,'finalized')) {
      if (pending) return { hash: pending };
      throw Error('Payment recorded. Wait for finality and retry without paying again.');
    }
    return;
  }
  if (pending) {
    if (await registrationReceiptStatus(provider, wallet, pending) !== 'failed') return { hash: pending };
    localStorage.removeItem(key);
  } else if (localStorage.getItem(key)) {
    throw Error('Saved registration transaction could not be verified.');
  }
  const exemption = await read(registrar,'0x398daa85' + word(wallet));
  if (exemption > 1n) throw Error('Invalid exemption response.');
  const fee = exemption ? 0n : await read(pricing,'0x5b9d2b61');
  if (!exemption && fee === 0n) throw Error('Invalid registration price.');
  const quote = {
    usd: exemption ? 'US$0.00 · fee-exempt' : 'US$10.00',
    eth: formatAmount(fee),
    registrar,
    treasury,
    exempt: Boolean(exemption),
  };
  signal?.throwIfAborted();
  if (!await confirmQuote(quote, signal)) throw Error('Registration cancelled.');
  signal?.throwIfAborted();
  if (await read(registrar,'0x7ce91411') !== BigInt(pricing) ||
      await read(registrar,'0x61d027b3') !== BigInt(treasury) ||
      await read(pricing,'0x4ce27318') !== 10n) throw Error('Registration configuration changed. No transaction sent.');
  await checkWallet();
  signal?.throwIfAborted();
  const deadline = Math.floor(Date.now()/1000) + 300;
  const hash = await provider.request({method:'eth_sendTransaction',params:[{
    from:wallet, to:registrar, value:'0x' + fee.toString(16),
    data:'0xd66d6c10' + word(fee) + word(deadline)
  }]});
  if (!transactionHash.test(hash ?? '')) throw Error('Wallet did not return a valid registration transaction hash.');
  localStorage.setItem(key, hash);
  return { hash };
}
