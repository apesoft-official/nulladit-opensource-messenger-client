import { usesAurora, auroraPanel, auroraContacts } from './aurora-client.js';
import { nodeBase } from './session-auth.js';
import { removeWithdrawnNicknames } from './contact-nicknames.js';
import { bindWalletComposer, walletComposer } from './wallet-message.js';
import { chatHistoryTransfer } from './chat-history.js';

async function post(path, sessionToken) {
  const url = new URL(path, nodeBase());
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_token: sessionToken }),
    cache: 'no-store',
    credentials: 'include',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    throw new Error('Gateway account data unavailable (' + response.status + ')');
  }
  return response.json();
}

export async function loadAccountSnapshot(state) {
  if (!state.session || (!usesAurora && !state.walletOnly)) return;
  const token = state.session;
  const selected = state.accountSnapshot?.token === token ? state.accountSnapshot.selected : undefined;
  state.accountSnapshot = null;
  state.accountSnapshotBusy = true;
  state.accountSnapshotError = '';
  try {
    if (usesAurora && !state.sessionWallet) throw Error('An active wallet is required');
    const [contactResult, inboxResult] = usesAurora
      ? [await auroraContacts(state, token), {identity:state.identity,messages:[]}]
      : await Promise.all([
          post('/contacts', state.session),
          post('/inbox', state.session),
        ]);
    if (contactResult.identity !== state.identity ||
        inboxResult.identity !== state.identity ||
        !Array.isArray(contactResult.contacts) ||
        !Array.isArray(inboxResult.messages)) {
      throw new Error('The gateway returned an invalid account snapshot');
    }
    if (state.session !== token) return;
    if (!usesAurora) removeWithdrawnNicknames(state, nodeBase().origin, contactResult.contacts);
    if (usesAurora && contactResult.contacts.some(c => !c || c.mutual !== true ||
        typeof c.identity !== 'string' || !/^[a-z0-9_-]{3,32}$/.test(c.identity) || c.identity === state.identity)) {
      throw Error('Invalid Aurora contact roster');
    }
    state.accountSnapshot = {
      token,
      selected,
      contacts: contactResult.contacts,
      sendAuthorization: contactResult.send_authorization,
      encryptedMessages: inboxResult.messages,
    };
  } catch (error) {
    if (state.session !== token) return;
    state.accountSnapshot = null;
    state.accountSnapshotError = error?.message || 'Account data could not be synchronized';
  } finally {
    if (state.session === token) state.accountSnapshotBusy = false;
  }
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
        <p>Your original browser stores private identity keys in IndexedDB as non-exportable WebCrypto keys. This browser can show your encrypted inbox. Reading messages and replies still requires the original keys.</p>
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
        ${messages.map(() => '<div class="message"><div class="bubble">Encrypted message · device key required</div></div>').join('')}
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
    await loadAccountSnapshot(state);
    render();
  });
}
