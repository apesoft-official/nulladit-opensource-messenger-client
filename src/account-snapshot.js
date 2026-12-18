import { messageBadge } from './message-badge.js';
import { usesAurora, auroraPanel, auroraContacts } from './aurora-client.js';
import { nodeBase } from './session-auth.js';
import { removeWithdrawnNicknames } from './contact-nicknames.js';
import { bindWalletComposer, walletComposer } from './wallet-message.js';
import { chatHistoryTransfer } from './chat-history.js';

const sessions = new WeakMap();
const rateLimitMessage = 'Contact approvals are rate-limited. Wait before refreshing.';

export function resetAccountReads(state) {
  const session = sessions.get(state);
  sessions.delete(state);
  session?.controller.abort();
  state.contactApprovals = null;
  state.accountSnapshot = null;
  state.accountSnapshotError = '';
  state.accountSnapshotBusy = false;
}

function sessionFor(state) {
  if (!state.session || !(state.sessionExpires * 1000 > Date.now())) return null;
  let session = sessions.get(state);
  if (!session || session.token !== state.session || session.identity !== state.identity) {
    resetAccountReads(state);
    session = { token: state.session, identity: state.identity, controller: new AbortController() };
    sessions.set(state, session);
  }
  return session;
}

function current(state, session) {
  return sessions.get(state) === session && session.token === state.session &&
    session.identity === state.identity && state.sessionExpires * 1000 > Date.now();
}

function retryDeadline(header) {
  const value = header?.trim();
  const now = Date.now();
  const deadline = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value);
  return Number.isSafeInteger(deadline) ? Math.max(now, deadline) : now + 60000;
}

async function post(path, session) {
  const controller = new AbortController();
  const owner = session.controller.signal;
  owner.throwIfAborted();
  const timeout = setTimeout(() => controller.abort(), 15000);
  const abort = () => {
    clearTimeout(timeout);
    controller.abort();
  };
  owner.addEventListener('abort', abort, { once: true });
  try {
    const response = await fetch(new URL(path, nodeBase()), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_token: session.token }),
      cache: 'no-store', credentials: 'include', redirect: 'error', signal: controller.signal,
    });
    if (!response.ok) {
      const limited = path === '/contacts' && response.status === 429;
      throw Object.assign(new Error(limited ? rateLimitMessage :
        'Gateway account data unavailable (' + response.status + ')'), {
        status: response.status, retryAt: limited ? retryDeadline(response.headers.get('Retry-After')) : 0,
      });
    }
    const result = await response.json();
    if (result?.identity !== session.identity ||
        !Array.isArray(path === '/contacts' ? result.contacts : result.messages)) {
      throw Object.assign(new Error('The gateway returned invalid account data'), { invalid: true });
    }
    return result;
  } finally {
    clearTimeout(timeout);
    owner.removeEventListener('abort', abort);
  }
}

function handleReadError(state, error) {
  if (error.invalid || error.status === 401 || error.status === 403) {
    state.accountSnapshot = null;
    state.contactApprovals = null;
  } else if (state.accountSnapshot) {
    // Keep the last conversation list for display. Sending needs fresh capability data.
    state.accountSnapshot.sendAuthorization = undefined;
  }
}

export function loadContactApprovals(state, { afterMutation = false } = {}) {
  const session = sessionFor(state);
  if (!session) return Promise.resolve(null);
  if (session.contacts) {
    if (afterMutation) session.contactsDirty = true;
    return session.contacts;
  }
  if (state.contactApprovals?.retryAt > Date.now()) {
    return Promise.reject(new Error(rateLimitMessage));
  }

  const approvals = { token: session.token, pending: true, message: 'Checking approvals…' };
  state.contactApprovals = approvals;
  session.contacts = post('/contacts', session).then(result => {
    if (!current(state, session) || session.contactsDirty) return null;
    approvals.contacts = result.contacts.map(({identity, mutual}) => ({identity, mutual}));
    approvals.message = '';
    removeWithdrawnNicknames(state, nodeBase().origin, approvals.contacts);
    if (usesAurora) session.approvalVersion = approvals;
    if (usesAurora && state.accountSnapshot) {
      // Never keep withdrawn peers selectable while refreshing the signed-in roster.
      state.accountSnapshot.contacts = state.accountSnapshot.contacts.filter(peer =>
        approvals.contacts.some(c => c.identity === peer.identity && c.mutual === true));
    }
    if (!usesAurora && state.walletOnly && (state.accountSnapshot || session.snapshot)) {
      state.accountSnapshot = {
        encryptedMessages: [], ...state.accountSnapshot, token: session.token,
        contacts: result.contacts, sendAuthorization: result.send_authorization,
      };
    }
    if (state.accountSnapshotError === rateLimitMessage) state.accountSnapshotError = '';
    return result;
  }).catch(error => {
    if (current(state, session)) {
      handleReadError(state, error);
      approvals.retryAt = error.retryAt;
      approvals.message = error.status === 429 ? rateLimitMessage : 'Approval status unavailable. Refresh to retry.';
      state.contactApprovals = approvals;
    }
    throw error;
  }).finally(() => {
    approvals.pending = false;
    session.contacts = null;
  }).then(result => {
    if (!current(state, session) || !session.contactsDirty) return result;
    session.contactsDirty = false;
    return loadContactApprovals(state);
  }, error => {
    const dirty = session.contactsDirty;
    session.contactsDirty = false;
    if (dirty && current(state, session) && !error.invalid &&
        ![401, 403, 429].includes(error.status)) return loadContactApprovals(state);
    throw error;
  });
  return session.contacts;
}

export function loadAccountSnapshot(state) {
  if (!usesAurora && !state.walletOnly) return Promise.resolve(false);
  const session = sessionFor(state);
  if (!session) return Promise.resolve(false);
  if (session.snapshot) return session.snapshot;
  state.accountSnapshotBusy = true;
  state.accountSnapshotError = '';
  session.snapshot = (async () => {
    try {
      if (usesAurora) {
        const version = session.approvalVersion;
        const wallet = state.sessionWallet;
        const result = await auroraContacts(state, session.token, session.controller.signal);
        if (!current(state, session)) return false;
        if (version !== session.approvalVersion) return false;
        if (!wallet || wallet !== state.sessionWallet || result?.identity !== session.identity ||
            !Array.isArray(result.contacts) || result.contacts.some(c => !c || c.mutual !== true ||
              typeof c.identity !== 'string' || !/^[a-z0-9_-]{3,32}$/.test(c.identity) || c.identity === session.identity)) {
          throw Error('Invalid Aurora contact roster');
        }
        state.accountSnapshot = {token: session.token, selected: state.accountSnapshot?.selected,
          contacts: result.contacts, encryptedMessages: []};
        return true;
      }
      // Respect the shared Contacts cooldown before starting an inbox request.
      const contacts = await loadContactApprovals(state);
      if (!contacts || !current(state, session)) return false;
      const inbox = await post('/inbox', session);
      if (!current(state, session)) return false;
      // A newer Contacts read or a selection change can occur while the inbox loads.
      if (state.accountSnapshot) state.accountSnapshot.encryptedMessages = inbox.messages;
    } catch (error) {
      if (!current(state, session)) return false;
      if (usesAurora) state.accountSnapshot = null;
      handleReadError(state, error);
      state.accountSnapshotError = error.message || 'Account data could not be synchronized';
    } finally {
      session.snapshot = null;
      if (current(state, session)) state.accountSnapshotBusy = false;
    }
    return current(state, session);
  })();
  return session.snapshot;
}

export async function refreshAuroraRoster(state) {
  const session = sessionFor(state);
  if (!usesAurora || !session) return;
  if (session.snapshot) await session.snapshot;
  if (current(state, session)) await loadAccountSnapshot(state);
}

export function accountSnapshotView(state, esc) {
  const snapshot = state.accountSnapshot?.token === state.session ? state.accountSnapshot : null;
  const contacts = snapshot?.contacts || [];
  const selected = contacts.find(contact => contact.identity === snapshot.selected)?.identity || contacts[0]?.identity;
  const messages = selected ? snapshot.encryptedMessages.filter(message => message?.sender === selected) : [];
  const composer = usesAurora ? null : walletComposer(state, snapshot);
  const selectedContact = contacts.find(contact => contact.identity === selected);
  const unavailable = usesAurora || !selectedContact || composer ? '' :
    selectedContact.mutual === false ? 'Both contacts must approve each other before sending.' :
    state.walletKind === 'phantom' ? 'Use a ZKsync Era messaging session to send.' :
    'Use your registered browser to send. This session can only show encrypted messages.';
  const keyInfo = `<details class="device-key-info">
        <summary>About device keys</summary>
        <p>Your wallet is signed in. This view can list encrypted history. A matching local key has not been verified in this browser profile. Open the browser profile you used to finish account setup to read messages that require the original keys.</p>
      </details>`;
  return `<div class="message-layout">
    <aside class="contact-panel"><h2>Messages</h2><p>Signed in as ${esc(state.identity)}</p>
      ${contacts.map(contact => `<button type="button" class="contact" data-snapshot-peer="${esc(contact.identity)}" aria-pressed="${contact.identity === selected}">${esc(contact.identity)}</button>`).join('')}
      ${state.accountSnapshotBusy ? '<p role="status">Loading conversations…</p>' : ''}
      ${state.accountSnapshotError ? `<p role="alert">${esc(state.accountSnapshotError)}</p>` : ''}
      ${unavailable ? `<p>${unavailable}</p>` : ''}
      <button id="refresh-account-snapshot" ${state.accountSnapshotBusy ? 'disabled' : ''}>${usesAurora ? 'Refresh contacts' : 'Refresh inbox'}</button>
    </aside>
    ${usesAurora ? auroraPanel(selected, esc) : `<section class="chat-panel">
      <header class="chat-head">
        <h2 data-chat-peer="${esc(selected || '')}">${esc(selected || 'Conversations')}</h2>
        ${composer ? `<div class="send-options">${chatHistoryTransfer}${keyInfo}</div>` : chatHistoryTransfer}
      </header>
      <div class="chat-body">
        ${messages.length ? `<p class="bubble" role="status">${messageBadge(null)}${messages.length} encrypted message${messages.length === 1 ? '' : 's'} from ${esc(selected)}. Use the original device to read them.</p>` : ''}
        ${composer ? '<div id="wallet-send-status" role="status"></div>' : ''}
        ${snapshot && !contacts.length ? '<p>No saved contacts.</p>' : ''}
      </div>
      ${composer || keyInfo}
    </section>`}</div>`;
}

export function bindAccountSnapshot(state, render, validate) {
  if (!usesAurora) bindWalletComposer(state, validate);
  for (const button of document.querySelectorAll('[data-snapshot-peer]')) {
    button.addEventListener('click', () => {
      if (state.accountSnapshot?.token !== state.session) return;
      state.accountSnapshot.selected = button.dataset.snapshotPeer;
      render();
    });
  }
  document.querySelector('#refresh-account-snapshot')?.addEventListener('click', async () => {
    if (state.accountSnapshotBusy) return;
    if (await loadAccountSnapshot(state)) render();
  });
}
