import { walletSite } from './site-origin.js';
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
  drafts.delete(state);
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
  activations.delete(state);
}

function selected(snapshot) {
  return snapshot.contacts.find(c => c.identity === snapshot.selected) || snapshot.contacts[0];
}

function enabled(state, snapshot, contact) {
  return snapshot?.sendAuthorization === walletSendVersion && state.walletOnly &&
    state.session && state.session === snapshot.token && state.walletKind !== 'phantom' &&
    state.wallet && state.wallet === state.sessionWallet && /^0x[a-f0-9]{40}$/i.test(state.wallet) &&
    snapshot.contacts.filter(row => row?.identity === contact?.identity).length === 1 &&
    contact?.mutual === true && validId(contact.identity) && contact.identity !== state.identity &&
    validId(state.identity) && typeof contact.encryption_public === 'string' &&
    /^[A-Za-z0-9+/]{43}=$/.test(contact.encryption_public) &&
    btoa(atob(contact.encryption_public)) === contact.encryption_public;
}

// Retain drafts through an inbox refresh, scoped to this login and recipient.
// Never persist drafts, plaintext, wallet proofs or temporary signing keys.
function conversation(state, peer) {
  let page = drafts.get(state);
  if (!page || page.token !== state.session || page.wallet !== state.wallet ||
      page.identity !== state.identity || page.provider !== state.walletProvider ||
      page.expires !== state.sessionExpires || page.origin !== nodeBase().origin) {
    page = {token: state.session, wallet: state.wallet, identity: state.identity,
      provider: state.walletProvider, expires: state.sessionExpires, origin: nodeBase().origin, peers: new Map()};
    drafts.set(state, page);
  }
  if (!page.peers.has(peer)) page.peers.set(peer, {draft: '', sent: [], status: '', pending: false});
  return page.peers.get(peer);
}

function verificationScope(state, peer) {
  return 'nulladit:wallet-contact:v1:' + JSON.stringify(
    [nodeBase().origin, 324, state.wallet.toLowerCase(), state.identity, peer]);
}

function trusted(state, contact, chat) {
  const scope = 'nulladit:verified-contacts:v1:' + nodeBase().origin + ':324:' +
    state.wallet.toLowerCase() + ':' + state.identity;
  const entries = JSON.parse(localStorage.getItem(scope) ?? '[]');
  if (!Array.isArray(entries) || entries.length > 1000 ||
      entries.some(pair => !Array.isArray(pair) || pair.length !== 2)) throw Error();
  const pins = entries.filter(pair => pair[0] === contact.identity);
  if (pins.some(pair => pair[1] !== contact.encryption_public)) throw Error();
  const saved = localStorage.getItem(verificationScope(state, contact.identity));
  if ((saved !== null && saved !== contact.encryption_public) ||
      (chat.seen && chat.seen !== contact.encryption_public) ||
      (chat.checked && chat.checked !== contact.encryption_public)) throw Error();
  return pins.length > 0 || saved !== null || chat.checked === contact.encryption_public;
}

export function walletComposer(state, snapshot) {
  if (!snapshot || !enabled(state, snapshot, selected(snapshot))) return '';
  return `<form class="composer" id="wallet-composer" autocomplete="off">
    <input name="message" aria-label="Message (maximum 500 Unicode characters)" maxlength="${MAX_MESSAGE_CHARACTERS * 2}"
      placeholder="New encrypted message" required>
    <button disabled>Send</button>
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
    `${walletSite()} | ZKsync Era (324)`,
    'Allow this browser to send messages to mutual contacts until sign-out or expiry.',
    'Further messages will not require wallet prompts. Check the code before signing.',
    'No transaction, contact changes or access to encrypted history.',
    'Code: ' + code,
    'Expires (UTC): ' + new Date(expires * 1000).toISOString().replace('.000Z', 'Z'),
    'Session commitment: ' + digest,
  ].join('\n');
  return { code, prompt, token, identity, wallet, provider, digest, privateKey: pair.privateKey,
    proof: { version: walletSendVersion, expires, device_public } };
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

export function bindWalletComposer(state, validate) {
  const form = document.querySelector('#wallet-composer');
  if (!form) return;
  const snapshot = state.accountSnapshot;
  const contact = selected(snapshot);
  const chat = conversation(state, contact.identity);
  // Capture the exact pair the user saw, including across awaits.
  const peer = contact.identity, key = contact.encryption_public;
  const origin = nodeBase().origin;
  const input = form.elements.message;
  const output = document.querySelector('#wallet-send-status');
  const { session, sessionExpires, wallet, walletProvider, identity } = state;
  const current = () => form.isConnected && state.tab === 'messages' && state.accountSnapshot === snapshot &&
    state.session === session && state.wallet === wallet && state.walletProvider === walletProvider &&
    state.identity === identity && selected(snapshot) === contact && enabled(state, snapshot, contact) &&
    drafts.get(state)?.peers.get(peer) === chat &&
    contact.identity === peer && contact.encryption_public === key && nodeBase().origin === origin &&
    state.sessionExpires === sessionExpires && sessionExpires * 1000 > Date.now();
  const send = form.querySelector('button');
  // Compute the public comparison code in advance. No wallet call or request here.
  let prepared, preparationStarted = false;
  const check = document.createElement('details');
  check.className = 'wallet-peer-check';
  check.hidden = true;
  check.innerHTML = `<summary>Verify <bdi></bdi> to send</summary>
    <p>Compare all 11 groups with <strong>Whitelist → Saved contact key</strong> on your
    original device or check directly with your contact. Stop if any group differs.</p>
    <code dir="ltr" translate="no"></code>
    <button type="button">Keys match · remember here</button>
    <button type="button" class="secondary">Keys match · this session only</button>`;
  check.addEventListener('toggle', () => {
    if (check.open && !check.hidden) check.scrollIntoView({block: 'start', inline: 'nearest'});
  });
  check.querySelector('bdi').textContent = peer;
  check.querySelector('code').textContent = key.match(/.{4}/g).join(' ');
  output.before(check);
  const [remember, once] = check.querySelectorAll('button');
  const forget = document.createElement('button');
  forget.type = 'button';
  forget.className = 'secondary';
  forget.textContent = 'Forget this contact check on this browser';
  forget.hidden = true;
  form.closest('.chat-panel')?.querySelector('.device-key-info')?.append(forget);
  forget.addEventListener('click', () => {
    if (!current() || chat.pending) return;
    try {
      if (localStorage.getItem(verificationScope(state, peer)) !== key) return;
      localStorage.removeItem(verificationScope(state, peer));
      chat.checked = undefined;
      chat.status = '';
    } catch { chat.status = 'Could not remove the saved check.'; }
    chat.paint();
  });
  const conflict = 'Contact key changed or unavailable. Sending is blocked. Check with your contact.';
  async function confirmComparison(keep) {
    if (!current() || chat.pending || !check.open || check.hidden) return;
    chat.pending = true;
    chat.status = '';
    chat.paint();
    try {
      if (!await validate(session) || !current()) throw Error();
      const record = () => {
        if (!current()) throw Error();
        if (trusted(state, contact, chat)) return;
        if (keep) localStorage.setItem(verificationScope(state, peer), key);
        else chat.checked = key;
      };
      if (keep) await navigator.locks.request(verificationScope(state, peer), record);
      else record();
    } catch {
      chat.status = 'Could not verify this contact. Check the wallet and browser storage.';
    } finally {
      chat.pending = false;
      chat.paint();
    }
  }
  remember.hidden = !navigator.locks?.request;
  remember.addEventListener('click', () => confirmComparison(true));
  once.addEventListener('click', () => confirmComparison(false));

  // Render the scope before Send. Only an explicit submit may open the wallet.
  chat.paint = () => {
    if (!form.isConnected) return;
    if (input.value !== chat.draft) input.value = chat.draft;
    input.readOnly = chat.pending;
    let verified = false, blocked = false;
    forget.hidden = true;
    forget.disabled = chat.pending;
    try {
      verified = trusted(state, contact, chat);
      if (verified) chat.seen = key;
      forget.hidden = localStorage.getItem(verificationScope(state, peer)) !== key;
    } catch { blocked = true; verified = false; }
    check.hidden = blocked || verified;
    remember.disabled = once.disabled = chat.pending;
    const needsApproval = verified && !activeChat(state);
    if (needsApproval && !preparationStarted && current()) {
      preparationStarted = true;
      prepareActivation(state).then(grant => {
        if (current()) { prepared = grant; chat.paint(); }
      }, () => {
        if (current()) {
          chat.status = 'Could not prepare chat. Refresh your inbox to retry.';
          chat.paint();
        }
      });
    }
    send.disabled = chat.pending || !verified || (needsApproval && !prepared?.code);
    const note = needsApproval && !chat.pending && prepared ?
      'Sign once for all mutual contacts this session. Check ' + prepared.code +
        ' in your wallet. Read replies on your original device.' : '';
    output.textContent = blocked ? conflict : [chat.status, note].filter(Boolean).join(' ');
    output.parentElement.scrollTop = output.parentElement.scrollHeight;
  };
  function showSent({text, profile}) {
    const row = document.createElement('div');
    row.className = 'message mine';
    row.innerHTML = '<div class="bubble">' + messageBadge(profile) + '</div><div class="receipt">Accepted · visible here until refresh</div>';
    row.firstChild.append(text);
    check.before(row);
  }
  for (const item of chat.sent) showSent(item);
  chat.paint();
  input.addEventListener('input', () => {
    if (chat.pending) return;
    chat.draft = input.value;
    if (chat.status && (prepared || activeChat(state))) { chat.status = ''; chat.paint(); }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (chat.pending || !form.isConnected || send.disabled) return;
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
      if (!trusted(state, contact, chat)) throw Error();
      let grant = activeChat(state);
      if (!grant) {
        if (signing.get(state) === session) {
          chat.status = 'Finish the pending wallet request first.';
          return;
        }
        signing.set(state, session);
        try {
          grant = prepared;
          if (!grant || grant.token !== session || grant.identity !== identity ||
              grant.wallet !== wallet || grant.provider !== walletProvider ||
              grant.proof.expires !== sessionExpires) throw Error();
          failure = 'Wallet approval cancelled or expired. No message sent.';
          if (!current() || !await validate(session) || !current() || !trusted(state, contact, chat)) throw Error();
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
      }
      if (!current() || grant !== activeChat(state)) throw Error();
      const guard = async () => current() && await validate(session) && current() &&
        activeChat(state) === grant && trusted(state, contact, chat);
      failure = 'Cannot send. Check the current wallet, contact key and session.';
      if (!await guard()) throw Error();
      const signed = await prepareMessage(grant, {identity: peer, encryption_public: key}, text);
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
      chat.status = '';
    } catch (error) {
      chat.status = error?.status === 403 ? 'Send refused. Refresh and check mutual approval.' :
        error?.status === 429 ? 'Busy. Wait before trying again.' : failure;
    } finally {
      chat.pending = false;
      chat.paint();
    }
  });
}
