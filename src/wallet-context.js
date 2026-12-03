export async function assertWalletContext(provider, wallet, chainId = 324) {
  if (Number(await provider.request({ method: 'eth_chainId' })) !== chainId) {
    throw new Error(chainId === 1
      ? 'Select Ethereum Mainnet in Phantom and try again'
      : 'Switch to ZKsync Era Mainnet and retry');
  }
  if (!wallet) return;
  const accounts = await provider.request({ method: 'eth_accounts' });
  const selected = provider.isMetaMask === true ? provider.selectedAddress : undefined;
  if (accounts?.[0]?.toLowerCase() !== wallet.toLowerCase() ||
      (typeof selected === 'string' && selected.toLowerCase() !== wallet.toLowerCase())) {
    throw new Error('Connected wallet changed');
  }
}

const CHANNEL_NAME = 'nulladit-wallet-context-v1';
const STORAGE_KEY = 'nulladit.wallet-context-invalidated';
const INVALIDATION_TYPE = 'wallet-context-invalidated';

let channel = null;

function getChannel() {
  if (channel) return channel;
  if (typeof BroadcastChannel !== 'function') return null;
  try {
    channel = new BroadcastChannel(CHANNEL_NAME);
  } catch {
    channel = null;
  }
  return channel;
}

function notify(callback) {
  try { callback(); } catch {}
}

export function publishWalletContextInvalidation() {
  let published = false;
  try {
    const current = getChannel();
    if (current) {
      current.postMessage({ type: INVALIDATION_TYPE });
      published = true;
    }
  } catch {}

  // Storage events reach same-origin tabs in browsers without BroadcastChannel.
  // The value is a random event marker; it contains no wallet, session, or key data.
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const marker = typeof crypto?.randomUUID === 'function'
        ? crypto.randomUUID()
        : Date.now().toString(36) + Math.random().toString(36).slice(2);
      window.localStorage.setItem(STORAGE_KEY, marker);
      published = true;
    }
  } catch {}
  return published;
}

export function subscribeWalletContextInvalidation(onInvalidate) {
  if (typeof onInvalidate !== 'function') return () => {};
  const onMessage = event => {
    if (event?.data?.type === INVALIDATION_TYPE) notify(onInvalidate);
  };
  const onStorage = event => {
    if (event?.key === STORAGE_KEY && event.newValue) notify(onInvalidate);
  };

  const current = getChannel();
  try { current?.addEventListener('message', onMessage); } catch {}
  try {
    if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  } catch {}

  return () => {
    try { current?.removeEventListener('message', onMessage); } catch {}
    try {
      if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
    } catch {}
  };
}
