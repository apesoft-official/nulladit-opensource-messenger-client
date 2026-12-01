import { formatAmount } from './local-tools.js';

const pricing = '0xdebbc5932516c6fc083b2f2b8aad823402f148b5';
const treasury = '0x36d65a0c504ff318be9ee6c04531d2ebc8217906';
const word = value => BigInt(value).toString(16).padStart(64, '0');

export async function registerOnEra(provider, wallet, registrar, confirmQuote) {
  if (!/^0x[0-9a-f]{40}$/i.test(registrar)) throw Error('Invalid registrar configuration.');
  async function checkWallet() {
    const accounts = await provider.request({method:'eth_accounts'});
    if (accounts?.[0]?.toLowerCase() !== wallet.toLowerCase() ||
        Number(await provider.request({method:'eth_chainId'})) !== 324) throw Error('Wallet or network changed.');
  }
  async function read(to, data, block = 'latest') {
    const result = await provider.request({method:'eth_call', params:[{to, data}, block]});
    if (!/^0x[0-9a-f]{64}$/i.test(result)) throw Error('Registration contract unavailable.');
    return BigInt(result);
  }
  await checkWallet();
  if (await read(registrar,'0x7ce91411') !== BigInt(pricing) ||
      await read(registrar,'0x61d027b3') !== BigInt(treasury)) throw Error('Registrar configuration mismatch.');
  const lookup = '0x38463969' + word(wallet);
  const pendingKey = ['nulladit-registration', 324, registrar.toLowerCase(), wallet.toLowerCase()].join(':');
  if (await read(registrar,lookup)) {
    // A finalized block may predate the registrar deployment.
    const code = await provider.request({method:'eth_getCode', params:[registrar,'finalized']});
    if (code === '0x' || !await read(registrar,lookup,'finalized')) {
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
  const quote = [
    'One-time NULLADIT messaging account registration',
    'Registration fee: ' + (exemption ? 'US$0.00 (fee-exempt)' : 'US$10.00') + ' · ' + formatAmount(fee) + ' ETH',
    ...(exemption ? [] : ['Fee recipient: Apesoft Canada (apesoft.eth)', 'Treasury address: ' + treasury]),
    'Registration is valid across the NULLADIT network. Use this same wallet to chat through any third-party NULLADIT client without paying another network registration fee.',
    'If you report this wallet as compromised, you will need to pay Apesoft Canada a new registration fee to register a replacement wallet.',
    'Network: ZKsync Era. Network gas is additional.',
    'Your wallet will show the registration contract as the transaction destination: ' + registrar
  ].join('\n\n');
  if (!await confirmQuote(quote)) throw Error('Registration cancelled.');
  await checkWallet();
  const deadline = Math.floor(Date.now()/1000) + 300;
  const hash = await provider.request({method:'eth_sendTransaction',params:[{
    from:wallet, to:registrar, value:'0x' + fee.toString(16),
    data:'0xd66d6c10' + word(fee) + word(deadline)
  }]});
  localStorage.setItem(pendingKey, hash);
  throw Error('Registration submitted (' + hash + '). After finality, resume account setup.');
}
