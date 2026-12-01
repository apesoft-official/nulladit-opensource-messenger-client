import { nodeBase } from './session-auth.js';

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
    throw new Error('Frankfurt account data unavailable (' + response.status + ')');
  }
  return response.json();
}

export async function loadAccountSnapshot(state) {
  if (!state.session || !state.walletOnly) return;
  state.accountSnapshot = null;
  state.accountSnapshotBusy = true;
  state.accountSnapshotError = '';
  try {
    const [contactResult, inboxResult] = await Promise.all([
      post('/contacts/list', state.session),
      post('/inbox/session', state.session),
    ]);
    if (contactResult.identity !== state.identity ||
        inboxResult.identity !== state.identity ||
        !Array.isArray(contactResult.contacts) ||
        !Array.isArray(inboxResult.messages)) {
      throw new Error('Frankfurt returned an invalid account snapshot');
    }
    state.accountSnapshot = {
      contacts: contactResult.contacts,
      encryptedMessages: inboxResult.messages,
    };
  } catch (error) {
    state.accountSnapshot = null;
    state.accountSnapshotError = error?.message || 'Account data could not be synchronized';
  } finally {
    state.accountSnapshotBusy = false;
  }
}

export function accountSnapshotView(state, esc) {
  const snapshot = state.accountSnapshot;
  const contacts = snapshot?.contacts || [];
  const messageCount = snapshot?.encryptedMessages?.length || 0;
  return `<div class="content-page">
    <h2>Messages</h2>
    <article class="card">
      <h3>Signed in as ${esc(state.identity)}</h3>
      <p>Your wallet session is authenticated with Frankfurt.</p>
      ${state.accountSnapshotBusy ? '<p role="status">Synchronizing encrypted account data…</p>' : ''}
      ${state.accountSnapshotError ? `<p role="alert">${esc(state.accountSnapshotError)}</p>` : ''}
      ${snapshot ? `
        <p><strong>${contacts.length}</strong> saved contact${contacts.length === 1 ? '' : 's'} ·
        <strong>${messageCount}</strong> encrypted message${messageCount === 1 ? '' : 's'} held by the node.</p>
        <h4>Contacts</h4>
        ${contacts.length ? `<ul>${contacts.map(contact =>
          `<li><strong>${esc(contact.identity)}</strong> · ${contact.mutual ? 'mutually approved' : 'awaiting their approval'}</li>`
        ).join('')}</ul>` : '<p>No node-synchronized contacts are saved for this account.</p>'}
      ` : ''}
      <p><strong>Existing message text is still encrypted to the original device key.</strong>
      Frankfurt can return the ciphertext, but it cannot decrypt it. The original browser must be used once to migrate that history into the new wallet-unlocked encrypted account vault. No private key will be stored in readable form on Frankfurt or in browser storage.</p>
      <button id="refresh-account-snapshot" ${state.accountSnapshotBusy ? 'disabled' : ''}>Refresh account data</button>
    </article>
  </div>`;
}

export function bindAccountSnapshot(state, render) {
  document.querySelector('#refresh-account-snapshot')?.addEventListener('click', async () => {
    await loadAccountSnapshot(state);
    render();
  });
}
