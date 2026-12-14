import { messageBadge, messageProfile } from './message-badge.js';
import { MAX_MESSAGE_CHARACTERS, NulladitClient } from './api.js';
import { encryptMessage, signPayload } from './crypto.js';
import { observeEra, encodeBody } from './message-order.js';
import { nodeBase, signOnEra } from './session-auth.js';

export const walletSendVersion = 'wallet-chat-session-v1';
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{3,32}$/.test(value);
const drafts = new WeakMap();
const activations = new WeakMap();
const signing = new WeakMap();

export function forgetWalletActivation(state) {
  activations.delete(state);
  signing.delete(state);
}

function activeChat(state) {
  const grant = activations.get(state);
  if (!grant) return;
  if (grant.token === state.session && grant.identity === state.identity &&
      grant.wallet === state.wallet && grant.provider === state.walletProvider &&
      grant.proof.expires === state.sessionExpires && state.sessionExpires * 1000 > Date.now()) {
    return grant;
  }
  forgetWalletActivation(state);
}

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

function trusted(state, contact) {
  const scope = 'nulladit:verified-contacts:v1:' + nodeBase().origin + ':324:' +
    state.wallet.toLowerCase() + ':' + state.identity;
  const entries = JSON.parse(localStorage.getItem(scope) ?? '[]');
  if (!Array.isArray(entries) || entries.length > 1000 ||
      entries.some(pair => !Array.isArray(pair) || pair.length !== 2)) throw Error();
  const pins = entries.filter(pair => pair[0] === contact.identity);
  if (pins.some(pair => pair[1] !== contact.encryption_public)) throw Error();
  const confirmed = activeChat(state)?.verified.get(contact.identity);
  if (confirmed && confirmed !== contact.encryption_public) throw Error();
  return pins.length > 0 || confirmed === contact.encryption_public;
}

export function walletComposer(state, snapshot) {
  if (!snapshot || !enabled(state, snapshot, selected(snapshot))) return '';
  return `<form class="composer" id="wallet-composer" autocomplete="off">
    <input name="message" aria-label="Message (maximum 500 Unicode characters)" maxlength="${MAX_MESSAGE_CHARACTERS * 2}"
      placeholder="New encrypted message" required>
    <button>Send</button>
  </form>`;
}

async function prepareActivation(state) {
  const { session: token, identity, wallet, walletProvider: provider, sessionExpires: expires } = state;
  const pair = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']);
  const bytes = await crypto.subtle.exportKey('raw', pair.publicKey);
  const device_public = btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const fields = [walletSendVersion, token, identity, expires, device_public];
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(fields)));
  const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  const code = digest.slice(0, 12);
  const prompt = [
    'NULLADIT | Activate chat on this device',
    'https://nulladit.org | ZKsync Era (324)',
    'Allow this browser to send messages to mutual contacts until sign-out or expiry.',
    'Further messages will not require wallet prompts. Check the code before signing.',
    'No transaction, contact changes or access to encrypted history.',
    'Code: ' + code,
    'Expires (UTC): ' + new Date(expires * 1000).toISOString().replace('.000Z', 'Z'),
    'Session commitment: ' + digest,
  ].join('\n');
  return { code, prompt, token, identity, wallet, provider, digest, privateKey: pair.privateKey,
    verified: new Map(), proof: { version: walletSendVersion, expires, device_public } };
}

async function prepareMessage(grant, contact, text) {
  const order = await observeEra(grant.provider);
  const envelope = await encryptMessage(contact.encryption_public, encodeBody(text, order),
    grant.identity, contact.identity);
  const { signature } = await signPayload(grant.privateKey, 'NULLADIT:session-message:v1:', {
    activation: grant.digest, recipient_key: contact.encryption_public, envelope,
  });
  return { envelope, signature };
}

function review(form, contact, code, verified) {
  const dialog = document.createElement('dialog');
  dialog.className = 'wallet-send-review';
  dialog.setAttribute('aria-labelledby', 'wallet-send-title');
  dialog.innerHTML = `<form method="dialog" autocomplete="off">
    <h2 id="wallet-send-title">${code ? 'Activate chat and send to' : 'Send to'} <bdi></bdi>?</h2>
    ${code ? `<p>Check code <strong></strong> in your wallet. Sign once to send to any mutual contact
      until this session ends. Read replies and older messages on your original device.</p>` : ''}
    ${verified ? '' : `<label>Paste this contact’s public encryption key from a trusted source to verify it for this conversation.
        <input aria-label="Contact public encryption key" required spellcheck="false"></label>`}
    <p role="alert"></p>
    <button type="submit" value="cancel" formnovalidate>Cancel</button>
    <button type="submit" value="approve">${code ? 'Continue to wallet' : 'Verify and send'}</button>
  </form>`;
  dialog.querySelector('bdi').textContent = contact.identity;
  if (code) dialog.querySelector('strong').textContent = code;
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
  const { session, sessionExpires, wallet, walletProvider, identity } = state;
  const current = () => form.isConnected && state.tab === 'messages' && state.accountSnapshot === snapshot &&
    state.session === session && state.wallet === wallet && state.walletProvider === walletProvider &&
    state.identity === identity && selected(snapshot) === contact && enabled(state, snapshot, contact) &&
    state.sessionExpires === sessionExpires && sessionExpires * 1000 > Date.now();
  // A console render can replace this form while a wallet prompt is open.
  // Update only the current mount of this conversation when it settles.
  chat.paint = () => {
    if (!form.isConnected) return;
    if (input.value !== chat.draft) input.value = chat.draft;
    input.readOnly = chat.pending;
    form.querySelector('button').disabled = chat.pending;
    output.textContent = chat.status || (activeChat(state) ? 'Chat active · Read replies on your original device.' :
      'Sign once to activate sending for this session.');
    output.parentElement.scrollTop = output.parentElement.scrollHeight;
  };
  function showSent({text, profile}) {
    const row = document.createElement('div');
    row.className = 'message mine';
    row.innerHTML = '<div class="bubble">' + messageBadge(profile) + '</div><div class="receipt">Accepted · visible here until refresh</div>';
    row.firstChild.append(text);
    output.before(row);
  }
  for (const item of chat.sent) showSent(item);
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
      const verified = trusted(state, contact);
      let grant = activeChat(state);
      if (!grant) {
        if (signing.get(state) === session) {
          chat.status = 'Finish the pending wallet request first.';
          return;
        }
        signing.set(state, session);
        try {
          failure = 'Chat activation unavailable. Check browser support and ZKsync Era.';
          grant = await prepareActivation(state);
          if (!current() || !await review(form, contact, grant.code, verified)) {
            chat.status = 'Cancelled. No message sent.';
            return;
          }
          failure = 'Wallet approval cancelled or expired. No message sent.';
          if (!current() || !await validate(session) || !current()) throw Error();
          chat.status = 'Check code ' + grant.code + ' in your wallet.';
          chat.paint();
          const signature = await signOnEra(walletProvider, wallet, grant.prompt, sessionExpires);
          if (typeof signature !== 'string' || !/^0x[0-9a-f]{130}$/i.test(signature) ||
              !current() || !await validate(session) || !current()) throw Error();
          grant.proof.signature = signature;
          activations.set(state, grant);
        } finally {
          if (signing.get(state) === session) signing.delete(state);
        }
      } else if (!verified && !await review(form, contact, null, false)) {
        chat.status = 'Cancelled. No message sent.';
        return;
      }
      if (!current() || grant !== activeChat(state)) throw Error();
      if (!verified) grant.verified.set(contact.identity, contact.encryption_public);
      const guard = async () => current() && await validate(session) && current() &&
        activeChat(state) === grant && trusted(state, contact);
      failure = 'Cannot send. Check the current wallet, contact key and session.';
      if (!await guard()) throw Error();
      const signed = await prepareMessage(grant, contact, text);
      if (!await guard()) throw Error();
      failure = 'Acceptance unknown. Check with your contact before resending.';
      const api = new NulladitClient(nodeBase().origin, identity, null, session, guard);
      const result = await api.post('/submit', {sender: identity, signed, wallet_send: grant.proof});
      if (result.accepted !== true || !Number.isSafeInteger(result.index) || result.index < 0) throw Error();
      chat.draft = '';
      const item = {text, profile: messageProfile(signed.envelope)};
      chat.sent.push(item);
      if (chat.sent.length > 100) chat.sent.shift();
      showSent(item);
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
