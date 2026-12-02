import { formatAmount } from './local-tools.js';

const registrar = '0x18918563bf8876db7951321ee5ef7318d8685706';
const pricing = '0xdebbc5932516c6fc083b2f2b8aad823402f148b5';
const treasury = '0x36d65a0c504ff318be9ee6c04531d2ebc8217906';
const word = value => BigInt(value).toString(16).padStart(64, '0');

const registrationLookup = wallet => '0x38463969' + word(wallet);

export async function hasNetworkRegistration(provider, wallet) {
  if (Number(await provider.request({method: 'eth_chainId'})) !== 324) throw Error('Switch to ZKsync Era.');
  const value = await provider.request({method: 'eth_call', params: [
    {to: registrar, data: registrationLookup(wallet)}, 'latest'
  ]});
  if (!/^0x[0-9a-f]{64}$/i.test(value)) throw Error('Registration status unavailable.');
  return BigInt(value) !== 0n;
}

export async function registerOnEra(provider, wallet, confirmQuote, signal) {
  async function checkWallet() {
    signal?.throwIfAborted();
    const accounts = await provider.request({method:'eth_accounts'});
    if (accounts?.[0]?.toLowerCase() !== wallet.toLowerCase() ||
        Number(await provider.request({method:'eth_chainId'})) !== 324) throw Error('Wallet or network changed.');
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
  const pendingKey = ['nulladit-registration', 324, registrar, wallet.toLowerCase()].join(':');
  if (await read(registrar,lookup)) {
    if (!await read(registrar,lookup,'finalized')) {
      throw Error('Payment recorded. Wait for finality and retry without paying again.');
    }
    localStorage.removeItem(pendingKey);
    return;
  }
  const pending = localStorage.getItem(pendingKey);
  if (pending) {
    const receipt = await provider.request({method:'eth_getTransactionReceipt', params:[pending]});
    if (receipt?.status !== '0x0') throw Error('Registration is awaiting confirmation: ' + pending);
    localStorage.removeItem(pendingKey);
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
  localStorage.setItem(pendingKey, hash);
  throw Error('Registration submitted (' + hash + '). After finality, resume account setup.');
}
