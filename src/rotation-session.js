// Public session bridge only. Rotation policy, request construction and key
// replacement remain inside the reviewed private provider.
export function mountRotationSession({root,state,validate,onRotated,onUncertain,provider,origin,stop,signWallet,signFactor}) {
  const {session,identity,walletProvider,sessionWallet}=state;
  const wallet=sessionWallet?.toLowerCase();
  const signal=stop?.signal;
  if (!root?.isConnected || !signal || signal.aborted || typeof provider?.mountRotation!=='function' ||
      !session || !walletProvider?.request || !/^0x[a-f0-9]{40}$/.test(wallet) || provider.origin!==origin ||
      state.walletKind==='phantom' || typeof validate!=='function' || typeof signWallet!=='function' ||
      typeof signFactor!=='function') return false;
  const sameSession=()=>state.session===session && state.identity===identity && state.walletProvider===walletProvider &&
    state.wallet===sessionWallet && state.sessionWallet===sessionWallet &&
    provider.origin===origin;
  const current=()=>!signal.aborted && root.isConnected && state.tab==='contacts' &&
    sameSession() && state.sessionExpires*1000>Date.now();
  if (!current()) return false;
  const isActive=async()=>current() && await validate(session)===true && current();
  // Ending one approval must not end the whole session. Either cancellation
  // stops a pending signer, including one waiting on wallet validation.
  async function sign(attempt,invoke) {
    const stopSigning=attempt ? AbortSignal.any([signal,attempt]) : signal;
    const active=async()=>!stopSigning.aborted && await isActive() && !stopSigning.aborted;
    if (!await active()) throw Error('Wallet session changed');
    stopSigning.throwIfAborted();
    const signature=await invoke(stopSigning,active);
    if (!await active()) throw Error('Wallet session changed');
    stopSigning.throwIfAborted();
    return signature;
  }
  async function enroll(address,prompt,expires,attempt) {
    if (address!==wallet) throw Error('Wallet session changed');
    return sign(attempt,stopSigning=>signWallet({walletProvider,wallet,prompt,expires,signal:stopSigning}));
  }
  function localFactor(request) {
    return sign(request.signal,(stopSigning,active)=>
      signFactor({...request,identity,isActive:active,signal:stopSigning}));
  }
  let ended=false;
  try {
    provider.mountRotation(root,{identity,wallet,session,isActive,enroll,signFactor:localFactor,
      onRotated:result=>{
        if (ended || !current() || result?.account!==identity) return;
        ended=true;
        return onRotated?.(result);
      },
      onUncertain:()=>{
        // A submitted request can outlive Contacts. End only the captured
        // login, even when a new login uses the same account and wallet.
        if (ended || !sameSession()) return;
        ended=true;
        return onUncertain?.();
      }},signal);
    return true;
  } catch {
    stop.abort();
    root.replaceChildren();
    return false;
  }
}
