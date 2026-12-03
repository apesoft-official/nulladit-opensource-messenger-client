export const walletLabels = Object.freeze({
  metamask: 'MetaMask',
  coinbase: 'Coinbase Wallet',
  phantom: 'Phantom · existing accounts',
});
const walletIds = {metamask: 'io.metamask', coinbase: 'com.coinbase.wallet', phantom: 'app.phantom'};
const announced = new Map();
window.addEventListener('eip6963:announceProvider',event=>{
  const d=event.detail;
  if(d?.provider?.request && typeof d.info?.rdns==='string') announced.set(d.provider,d.info.rdns);
});
window.dispatchEvent(new Event('eip6963:requestProvider'));
export function selectProvider(kind, injected=window.ethereum, entries=announced){
  const matches=new Set();
  if (!Object.hasOwn(walletIds, kind)) throw Error('Choose a wallet first.');
  const rdns=walletIds[kind];
  for(const [p,id] of entries)if(id===rdns)matches.add(p);
  if(!matches.size){
    const phantom=window.phantom?.ethereum;
    const providers=Array.isArray(injected?.providers)?injected.providers:[injected];
    for(const p of kind==='phantom'?[phantom,...providers]:providers){
      if(!p?.request)continue;
      if(kind==='metamask'&&p.isMetaMask&&!p.isCoinbaseWallet&&!p.isPhantom&&p!==phantom)matches.add(p);
      if(kind==='coinbase'&&p.isCoinbaseWallet)matches.add(p);
      if(kind==='phantom'&&(p===phantom||p.isPhantom))matches.add(p);
    }
  }
  if(matches.size!==1)throw Error(matches.size?'Multiple matching wallets detected. Disable duplicates and retry.':kind==='phantom'?'Open NULLADIT in the Phantom app browser or enable the Phantom browser extension and reload.':'Selected wallet extension not detected. Install or enable it in Chrome, then reload.');
  return [...matches][0];
}

export function availableWalletKinds(){
  return Object.keys(walletLabels).filter(kind=>{
    try { selectProvider(kind); return true; } catch { return false; }
  });
}
