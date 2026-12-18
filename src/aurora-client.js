import provider from './aurora-provider.js';
import {nodeBase, signOnEra} from './session-auth.js';
import {signLocalRotationFactor} from './rotation-factor.js';

export const usesAurora = provider !== null;
let view;

export async function auroraContacts(state, token, signal) {
  const wallet = state.sessionWallet;
  const valid = () => usesAurora && provider.origin === nodeBase().origin &&
    !signal?.aborted && wallet && state.sessionWallet === wallet && token && state.session === token && state.sessionExpires * 1000 > Date.now();
  if (!valid()) throw Error('Aurora session or gateway changed');
  await provider.verify();
  if (!valid()) throw Error('Aurora session or gateway changed');
  return provider.contacts(token, signal);
}

export function closeAurora() {
  const previous = view;
  view = undefined;
  previous?.stop.abort();
  previous?.panel.remove();
}

export function auroraPanel(peer, escape) {
  return '<section class="chat-panel"><header class="chat-head"><h2>Aurora Passage</h2></header>' +
    (peer ? '<div class="aurora-session" data-ordinary-contact="' + escape(peer) + '"></div>'
      : '<p>Select a mutually approved contact to open encrypted chat.</p>') + '</section>';
}

export function attachAurora(state, validate) {
  const host = document.querySelector('[data-ordinary-contact]');
  if (!usesAurora || !host || !state.session || state.tab !== 'messages') return closeAurora();
  const peer = host.dataset.ordinaryContact;
  const {session, identity, walletProvider, sessionWallet} = state;
  const wallet = sessionWallet?.toLowerCase();
  const origin = nodeBase().origin;
  const current = () => state.session === session && state.identity === identity &&
    state.walletProvider === walletProvider && state.wallet === sessionWallet &&
    state.sessionWallet === sessionWallet && state.sessionExpires * 1000 > Date.now() &&
    state.tab === 'messages' && nodeBase().origin === origin &&
    state.accountSnapshot?.token === session &&
    state.accountSnapshot.contacts.some(c => c.identity === peer && c.mutual === true);
  if (!current() || state.walletKind === 'phantom' || !walletProvider?.request ||
      !/^0x[a-f0-9]{40}$/.test(wallet) || origin !== provider.origin || peer === identity) {
    closeAurora();
    host.textContent = 'Aurora requires a matching gateway, an active Era wallet and mutual approval.';
    return;
  }
  if (view?.peer === peer && view.valid()) {
    host.replaceChildren(view.panel);
    return;
  }
  closeAurora();
  const panel = document.createElement('div');
  const stop = new AbortController();
  const valid = () => !stop.signal.aborted && current() &&
    (state.accountSnapshot.selected || state.accountSnapshot.contacts[0]?.identity) === peer;
  view = {panel, stop, peer, valid};
  host.replaceChildren(panel);
  const isActive = async () => valid() && panel.isConnected && await validate(session) && valid() && panel.isConnected;
  async function enroll(address, prompt, expires) {
    if (address !== wallet || !await isActive()) throw Error('Wallet session changed');
    const response = await signOnEra(walletProvider, wallet, prompt, expires, stop.signal);
    if (!await isActive()) throw Error('Wallet session changed');
    return response;
  }
  try {
    provider.mount(panel, {identity, wallet, peer, session, isActive, enroll}, stop.signal);
  } catch {
    closeAurora();
    host.textContent = 'Could not open Aurora. No message was sent.';
  }
}

// This entry point exists only in the reviewed distribution. Never load a
// wallet-capable provider from the gateway or browser storage.
export const canEnrollContacts = typeof provider?.mountContacts === 'function';
let contactStop;
export function closeContactDevice() {
  contactStop?.abort();
  contactStop = undefined;
}

export function mountContactDevice(root, state, validate, ready) {
  closeContactDevice();
  const {session, identity, walletProvider, sessionWallet} = state;
  const wallet = sessionWallet?.toLowerCase();
  const origin = nodeBase().origin;
  if (!canEnrollContacts || !session || !walletProvider?.request ||
      !/^0x[a-f0-9]{40}$/.test(wallet) || provider.origin !== origin ||
      state.walletKind === 'phantom') return;
  const stop = contactStop = new AbortController();
  const current = () => !stop.signal.aborted && root.isConnected && state.tab === 'contacts' &&
    state.session === session && state.identity === identity && state.walletProvider === walletProvider &&
    state.wallet === sessionWallet && state.sessionWallet === sessionWallet &&
    state.sessionExpires * 1000 > Date.now() && nodeBase().origin === origin;
  const isActive = async () => current() && await validate(session) && current();
  async function enroll(address, prompt, expires) {
    if (address !== wallet || !await isActive()) throw Error('Wallet session changed');
    const signature = await signOnEra(walletProvider, wallet, prompt, expires, stop.signal);
    if (!await isActive()) throw Error('Wallet session changed');
    return signature;
  }
  provider.mountContacts(root, {identity, wallet, session, isActive, enroll,
    ready: change => {
      if (current()) ready({setContact: async (...args) => {
        if (!await isActive()) throw Error('Unlock this browser again.');
        const result = await change(...args);
        if (!await isActive()) throw Error('Wallet session changed');
        return result;
      }});
    }
  }, stop.signal);
}

// The public client exposes only the active session, wallet signature and a
// local factor-signing bridge. Rotation policy and request construction stay
// inside the reviewed private provider.
export const canRotateKeys = typeof provider?.mountRotation === 'function';
let rotationStop;
export function closeKeyRotation() {
  rotationStop?.abort();
  rotationStop = undefined;
}

export function mountKeyRotation(root, state, validate, onRotated) {
  closeKeyRotation();
  const {session, identity, walletProvider, sessionWallet} = state;
  const wallet = sessionWallet?.toLowerCase();
  const origin = nodeBase().origin;
  if (!canRotateKeys || !session || !walletProvider?.request ||
      !/^0x[a-f0-9]{40}$/.test(wallet) || provider.origin !== origin ||
      state.walletKind === 'phantom') return;
  const stop = rotationStop = new AbortController();
  const current = () => !stop.signal.aborted && root.isConnected && state.tab === 'contacts' &&
    state.session === session && state.identity === identity && state.walletProvider === walletProvider &&
    state.wallet === sessionWallet && state.sessionWallet === sessionWallet &&
    state.sessionExpires * 1000 > Date.now() && nodeBase().origin === origin;
  const isActive = async () => current() && await validate(session) && current();
  async function enroll(address, prompt, expires) {
    if (address !== wallet || !await isActive()) throw Error('Wallet session changed');
    const signature = await signOnEra(walletProvider, wallet, prompt, expires, stop.signal);
    if (!await isActive()) throw Error('Wallet session changed');
    return signature;
  }
  async function signFactor({authority, payload, bytes, signal}) {
    return signLocalRotationFactor({identity,authority,payload,bytes,isActive,signal});
  }
  provider.mountRotation(root,{identity,wallet,session,isActive,enroll,signFactor,
    onRotated:result => {
      if (current() && result?.account === identity) onRotated?.(result);
    }},stop.signal);
}

