import { MAX_MESSAGE_CHARACTERS, NulladitClient } from './api.js';
import { encryptMessage, signMessage } from './crypto.js';
import { observeEra, encodeBody } from './message-order.js';
import { nodeBase, signOnEra } from './session-auth.js';

export const walletSendVersion = 'wallet-envelope-v1';
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{3,32}$/.test(value);
const drafts = new WeakMap();

function selected(snapshot) {
  return snapshot.contacts.find(c => c.identity === snapshot.selected) || snapshot.contacts[0];
}

function enabled(state, snapshot, contact) {
  return snapshot?.sendAuthorization === walletSendVersion && state.walletOnly &&
    state.session && state.session === snapshot.token && state.walletKind !== 'phantom' &&
    contact?.mutual === true && validId(contact.identity) && contact.identity !== state.identity &&
    validId(state.identity) && typeof contact.encryption_public === 'string' &&
    /^[A-Za-z0-9+/]{43}=$/.test(contact.encryption_public) &&
    btoa(atob(contact.encryption_public)) === contact.encryption_public;
}

// Do not save drafts, session confirmations, plaintext or signing keys in browser storage.
function conversation(snapshot, peer) {
  if (!drafts.has(snapshot)) drafts.set(snapshot, new Map());
  const peers = drafts.get(snapshot);
  if (!peers.has(peer)) peers.set(peer, { draft: '', sent: [], status: '', pending: false });
  return peers.get(peer);
}

function trusted(state, contact, chat) {
  const scope = 'nulladit:verified-contacts:v1:' + nodeBase().origin + ':324:' +
    state.wallet.toLowerCase() + ':' + state.identity;
  const entries = JSON.parse(localStorage.getItem(scope) ?? '[]');
  if (!Array.isArray(entries) || entries.length > 1000 ||
      entries.some(pair => !Array.isArray(pair) || pair.length !== 2)) throw Error();
  const pins = entries.filter(pair => pair[0] === contact.identity);
  if (pins.some(pair => pair[1] !== contact.encryption_public)) throw Error();
  return pins.length > 0 || chat.confirmed === contact.encryption_public;
}

export function walletComposer(state, snapshot) {
  if (!snapshot || !enabled(state, snapshot, selected(snapshot))) return '';
  return `<form class="composer" id="wallet-composer" autocomplete="off">
    <input name="message" aria-label="Message (maximum 500 Unicode characters)" maxlength="${MAX_MESSAGE_CHARACTERS * 2}"
      placeholder="New encrypted message" required>
    <button>Send</button>
  </form>`;
}

async function prepare(state, contact, text) {
  const order = await observeEra(state.walletProvider);
  const envelope = await encryptMessage(contact.encryption_public, encodeBody(text, order),
    state.identity, contact.identity);
  const once = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']);
  const bytes = await crypto.subtle.exportKey('raw', once.publicKey);
  const device_public = btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const signed = await signMessage(once.privateKey, envelope);
  const expires = Math.min(Math.floor(Date.now() / 1000) + 120, state.sessionExpires);
  const fields = [walletSendVersion, state.session, expires, contact.encryption_public,
    device_public, envelope.version, envelope.sender, envelope.recipient, envelope.ephemeral_public,
    envelope.nonce, envelope.ciphertext, signed.signature];
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(fields)));
  const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  const code = digest.slice(0, 12);
  const prompt = [
    'NULLADIT | Authorize one encrypted message',
    'https://nulladit.org | ZKsync Era (324)',
    'Only sign if you just pressed Send and the code matches.',
    'No transaction, account changes or access to history.',
    'Code: ' + code,
    'Expires (UTC): ' + new Date(expires * 1000).toISOString().replace('.000Z', 'Z'),
    'Envelope: ' + digest,
  ].join('\n');
  return { code, prompt, signed, proof: { version: walletSendVersion, expires, device_public } };
}

function review(form, contact, code, verified) {
  const dialog = document.createElement('dialog');
  dialog.className = 'wallet-send-review';
  dialog.setAttribute('aria-labelledby', 'wallet-send-title');
  dialog.innerHTML = `<form method="dialog" autocomplete="off">
    <h2 id="wallet-send-title">Send to <bdi></bdi>?</h2>
    <p>Check code <strong></strong> in your wallet. One signature sends one message.
      Replies and older messages still need your original device.</p>
    ${verified ? '' : `<label>Paste this contact’s public encryption key from a trusted source to verify it for this conversation.
        <input aria-label="Contact public encryption key" required spellcheck="false"></label>`}
    <p role="alert"></p>
    <button type="submit" value="cancel" formnovalidate>Cancel</button>
    <button type="submit" value="approve">Continue to wallet</button>
  </form>`;
  dialog.querySelector('bdi').textContent = contact.identity;
  dialog.querySelector('strong').textContent = code;
  dialog.querySelector('form').addEventListener('submit', event => {
    if (event.submitter?.value === 'approve' && !verified &&
        dialog.querySelector('input').value.trim() !== contact.encryption_public) {
      event.preventDefault();
      dialog.querySelector('[role="alert"]').textContent = 'Key mismatch. Check directly with your contact.';
    }
  });
  form.after(dialog);
  dialog.showModal();
  return new Promise(resolve => {
    const finish = () => {
      observer.disconnect();
      const accepted = dialog.isConnected && dialog.returnValue === 'approve';
      dialog.remove();
      resolve(accepted);
    };
    const observer = new MutationObserver(() => { if (!dialog.isConnected) finish(); });
    observer.observe(document.body, { childList: true, subtree: true });
    dialog.addEventListener('close', finish, { once: true });
  });
}

export function bindWalletComposer(state, validate) {
  const form = document.querySelector('#wallet-composer');
  if (!form) return;
  const snapshot = state.accountSnapshot;
  const contact = selected(snapshot);
  const chat = conversation(snapshot, contact.identity);
  const input = form.elements.message;
  const output = document.querySelector('#wallet-send-status');
  const { session, wallet, walletProvider, identity } = state;
  const current = () => form.isConnected && state.tab === 'messages' && state.accountSnapshot === snapshot &&
    state.session === session && state.wallet === wallet && state.walletProvider === walletProvider &&
    state.identity === identity && selected(snapshot) === contact && enabled(state, snapshot, contact) &&
    state.sessionExpires * 1000 > Date.now();
  // A console render can replace this form while a wallet prompt is open.
  // Update only the current mount of this conversation when it settles.
  chat.paint = () => {
    if (!form.isConnected) return;
    if (input.value !== chat.draft) input.value = chat.draft;
    input.readOnly = chat.pending;
    form.querySelector('button').disabled = chat.pending;
    output.textContent = chat.status || 'Send only · Read replies on your original device.';
    output.parentElement.scrollTop = output.parentElement.scrollHeight;
  };
  function showSent(text) {
    const row = document.createElement('div');
    row.className = 'message mine';
    row.innerHTML = '<div class="bubble"></div><div class="receipt">Accepted · visible here until refresh</div>';
    row.firstChild.textContent = text;
    output.before(row);
  }
  for (const text of chat.sent) showSent(text);
  chat.paint();
  input.addEventListener('input', () => { if (!chat.pending) chat.draft = input.value; });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (chat.pending || !form.isConnected) return;
    if (!current()) {
      chat.status = 'Session changed. Sign in again to send.';
      return chat.paint();
    }
    const text = chat.draft = input.value;
    if (!text.trim() || Array.from(text).length > MAX_MESSAGE_CHARACTERS) {
      chat.status = 'Enter a message of up to 500 characters.';
      return chat.paint();
    }
    chat.pending = true;
    chat.status = 'Preparing encrypted message…';
    chat.paint();
    let failure = 'Wallet or session unavailable. Sign in again.';
    try {
      if (!await validate(session) || !current()) throw Error();
      failure = 'Cannot verify the saved recipient key. Send stopped.';
      const verified = trusted(state, contact, chat);
      failure = 'Cannot prepare this message. Check browser support and ZKsync Era.';
      const { code, prompt, signed, proof } = await prepare(state, contact, text);
      if (!current() || !await review(form, contact, code, verified)) {
        chat.status = 'Cancelled. No message sent.';
        return;
      }
      failure = 'Wallet approval cancelled or expired. No message sent.';
      if (!current() || !await validate(session) || !current()) throw Error();
      if (!verified) chat.confirmed = contact.encryption_public;
      chat.status = 'Check code ' + code + ' in your wallet.';
      chat.paint();
      const signature = await signOnEra(walletProvider, wallet, prompt, proof.expires);
      if (typeof signature !== 'string' || !/^0x[0-9a-f]{130}$/i.test(signature)) throw Error();
      proof.signature = signature;
      const guard = async () => current() && await validate(session) && current() && trusted(state, contact, chat);
      if (!await guard() || proof.expires * 1000 <= Date.now()) throw Error();
      failure = 'Acceptance unknown. Check with your contact before resending.';
      const api = new NulladitClient(nodeBase().origin, identity, null, session, guard);
      const result = await api.post('/submit', {sender: identity, signed, wallet_send: proof});
      if (result.accepted !== true || !Number.isSafeInteger(result.index) || result.index < 0) throw Error();
      chat.draft = '';
      chat.sent.push(text);
      if (chat.sent.length > 100) chat.sent.shift();
      showSent(text);
      chat.status = 'Accepted · Read replies on your original device.';
    } catch (error) {
      chat.status = error?.status === 403 ? 'Send refused. Refresh and check mutual approval.' :
        error?.status === 429 ? 'Busy. Wait before trying again.' : failure;
    } finally {
      chat.pending = false;
      chat.paint();
    }
  });
}
