// Public session bridge only. Rotation policy, request construction and key
// replacement remain inside the reviewed private provider.
export function mountRotationSession({root,state,validate,onRotated,provider,origin,stop,signWallet,signFactor}) {
  const {session,identity,walletProvider,sessionWallet}=state;
  const wallet=sessionWallet?.toLowerCase();
  const signal=stop?.signal;
  if (!root?.isConnected || !signal || signal.aborted || typeof provider?.mountRotation!=='function' ||
      !session || !walletProvider?.request || !/^0x[a-f0-9]{40}$/.test(wallet) || provider.origin!==origin ||
      state.walletKind==='phantom' || typeof validate!=='function' || typeof signWallet!=='function' ||
      typeof signFactor!=='function') return false;
  const current=()=>!signal.aborted && root.isConnected && state.tab==='contacts' &&
    state.session===session && state.identity===identity && state.walletProvider===walletProvider &&
    state.wallet===sessionWallet && state.sessionWallet===sessionWallet &&
    state.sessionExpires*1000>Date.now() && provider.origin===origin;
  if (!current()) return false;
  const isActive=async()=>current() && await validate(session)===true && current();
  async function enroll(address,prompt,expires) {
    if (address!==wallet || !await isActive()) throw Error('Wallet session changed');
    const signature=await signWallet({walletProvider,wallet,prompt,expires,signal});
    if (!await isActive()) throw Error('Wallet session changed');
    return signature;
  }
  async function localFactor(request) {
    if (!await isActive()) throw Error('Wallet session changed');
    const signature=await signFactor({...request,identity,isActive,signal});
    if (!await isActive()) throw Error('Wallet session changed');
    return signature;
  }
  try {
    provider.mountRotation(root,{identity,wallet,session,isActive,enroll,signFactor:localFactor,
      onRotated:result=>{
        if (current() && result?.account===identity) onRotated?.(result);
      }},signal);
    return true;
  } catch {
    stop.abort();
    root.replaceChildren();
    return false;
  }
}
