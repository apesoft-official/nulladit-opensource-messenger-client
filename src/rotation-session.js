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
