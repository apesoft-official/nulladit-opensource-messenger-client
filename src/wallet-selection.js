export const walletLabels = Object.freeze({
  metamask: 'MetaMask',
  coinbase: 'Base Wallet (No Nulladit support yet)',
  phantom: 'Phantom (no ZKsync Era support yet)',
});
const walletIds = {metamask: 'io.metamask', coinbase: 'com.coinbase.wallet', phantom: 'app.phantom'};
const announced = new Map();
const discoveryUnavailable = 'WALLET_PROVIDER_UNAVAILABLE';
window.addEventListener('eip6963:announceProvider',event=>{
  const d=event.detail;
  if(typeof d?.provider?.request === 'function' && typeof d.info?.rdns==='string') announced.set(d.provider,d.info.rdns);
});
window.dispatchEvent(new Event('eip6963:requestProvider'));
export function selectProvider(kind, injected=window.ethereum, entries=announced){
  const matches=new Set();
  if (!Object.hasOwn(walletIds, kind)) throw Error('Choose a wallet first.');
  const phantom = window.phantom?.ethereum;
  // Phantom can also expose a wallet chooser under window.ethereum.
  // Select its dedicated Ethereum provider before considering that shared global.
  if (kind === 'phantom' && typeof phantom?.request === 'function') return phantom;
  const rdns=walletIds[kind];
  for(const [p,id] of entries)if(id===rdns&&typeof p?.request==='function')matches.add(p);
  if(!matches.size){
    const providers=Array.isArray(injected?.providers)?injected.providers:[injected];
    for(const p of kind==='phantom'?[...providers,injected]:providers){
      if(typeof p?.request!=='function')continue;
      if(kind==='metamask'&&p.isMetaMask&&!p.isCoinbaseWallet&&!p.isPhantom&&p!==phantom)matches.add(p);
      if(kind==='coinbase'&&p.isCoinbaseWallet)matches.add(p);
      if(kind==='phantom'&&p.isPhantom===true)matches.add(p);
    }
  }
  if (matches.size > 1) throw Error('Multiple matching wallets detected. Disable duplicates and retry.');
  if (!matches.size) throw Object.assign(new Error('Selected wallet extension not detected. Install or enable it in Chrome, then reload.'), {
    code: discoveryUnavailable,
  });
  return [...matches][0];
}

export async function discoverPhantomProvider() {
  // The extension may finish injecting after the page loads. Ask again during
  // the connection attempt and allow asynchronous EIP-6963 announcements.
  for (let attempt = 0; attempt <= 16; attempt++) {
    try {
      return selectProvider('phantom');
    } catch (error) {
      if (error?.code !== discoveryUnavailable) throw error;
    }
    if (attempt < 16) {
      window.dispatchEvent(new Event('eip6963:requestProvider'));
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  }
  throw Error('Phantom’s Ethereum provider is unavailable. In Phantom, enable Ethereum under Settings → Active Networks. Check the site address and the extension’s site permissions, then reload. On mobile, open this site in Phantom’s in-app browser.');
}

export function availableWalletKinds(){
  return Object.keys(walletLabels).filter(kind=>{
    try { selectProvider(kind); return true; } catch { return false; }
  });
}
