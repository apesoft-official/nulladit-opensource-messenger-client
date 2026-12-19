import provider from './aurora-provider.js';
import {nodeBase, signOnEra} from './session-auth.js';

export const usesAurora = provider !== null;
let view;

// Only the packaged verifier can establish the gateway profile. A directory
// label, contact response or successful login says nothing about encryption.
function checkedProfile(config) {
  const p = config?.profile;
  if (p?.id !== 'nulladit-ordinary-mlkem768-x25519-signal-spqr-v1' ||
      p.handshake_classical !== 'X25519' || p.handshake_post_quantum !== 'ML-KEM-768' ||
      p.continuous_classical !== 'X25519-Double-Ratchet' ||
      p.continuous_post_quantum !== 'SPQR-v1-ML-KEM-768' ||
      typeof p.production_approved !== 'boolean' ||
      typeof config.release !== 'string' || !/^[a-f0-9]{40}$/.test(config.release) ||
      typeof config.receiptFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(config.receiptFingerprint)) return null;
  return {production: p.production_approved, revision: config.release.slice(0, 7)};
}

export async function auroraContacts(state, token, signal) {
  const wallet = state.sessionWallet;
  const valid = () => usesAurora && provider.origin === nodeBase().origin &&
    !signal?.aborted && wallet && state.sessionWallet === wallet && token && state.session === token && state.sessionExpires * 1000 > Date.now();
  if (!valid()) throw Error('Aurora session or gateway changed');
  const profile = checkedProfile(await provider.verify());
  if (!valid()) throw Error('Aurora session or gateway changed');
  const roster = await provider.contacts(token, signal);
  if (!valid()) throw Error('Aurora session or gateway changed');
  return {roster, profile};
}

export function closeAurora() {
  const previous = view;
  view = undefined;
  previous?.stop.abort();
  previous?.panel.remove();
}

function unlockInfo(profile, escape) {
  if (!profile) return '<p class="aurora-notice" role="status">Encryption profile unconfirmed. Refresh contacts before authorizing this device.</p>';
  const label = profile.production ? 'Gateway profile verified at last refresh' : 'Test gateway · Testing only';
  return `<section class="aurora-unlock" aria-label="Messaging encryption and device authorization">
    <strong class="aurora-profile">${label} · ${escape(profile.revision)}</strong>
    <dl>
      <dt>Key exchange</dt><dd>X25519 + ML-KEM-768</dd>
      <dt>Key updates</dt><dd>X25519 Double Ratchet + SPQR v1 <span>(ML-KEM-768)</span></dd>
      <dt>Local protection</dt><dd>WebAuthn PRF · <span>HKDF-SHA-256</span> · <span>AES-256-GCM</span></dd>
    </dl>
    <p>Your passkey unlocks messaging here. You verify your contact’s device separately.</p>
    <p><strong>New device?</strong> Sign “NULLADIT Device Authorization” in your wallet to link this device’s Ed25519 public key to your account. No payment or gas fee.</p>
  </section>`;
}

export function auroraPanel(peer, escape, profile, busy, failed) {
  const header = '<header class="chat-head aurora-heading"><h2>Aurora Passage</h2></header>';
  if (!peer) {
    const notice = busy ? 'Checking the gateway and loading contacts…' :
      failed ? 'Messaging unavailable. Refresh contacts to try again.' :
      'Select a mutually approved contact to open encrypted chat.';
    return `<section class="chat-panel">${header}<p class="aurora-notice" role="status">${notice}</p></section>`;
  }
  return `<section class="chat-panel">${header}
    <div class="aurora-session">
      ${unlockInfo(profile, escape)}
      <div data-ordinary-contact="${escape(peer)}"></div>
      <p class="aurora-wait" role="status">Please wait. Check your device or wallet for a prompt.</p>
    </div></section>`;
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
