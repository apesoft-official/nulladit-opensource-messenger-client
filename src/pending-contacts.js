// Browser-local address book. Only the gateway can confirm a network approval.
function scope(state, origin) {
  if (!state.session || !(state.sessionExpires * 1000 > Date.now()) ||
      !/^0x[0-9a-f]{40}$/i.test(state.wallet) || state.sessionWallet !== state.wallet ||
      !state.identity) throw Error('Sign in again to manage contacts.');
  return 'nulladit:pending-contacts:v1:' + JSON.stringify([origin, 324, state.wallet.toLowerCase(), state.identity]);
}

function read(key) {
  const entries = JSON.parse(localStorage.getItem(key) || '[]');
  if (!Array.isArray(entries) || entries.length > 1000 ||
      !entries.every(row => Array.isArray(row) && row.length === 2 &&
        typeof row[0] === 'string' && /^[a-z0-9_-]{3,32}$/.test(row[0]) &&
        typeof row[1] === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(row[1]) &&
        btoa(atob(row[1])) === row[1])) throw Error('Invalid contact list');
  return new Map(entries);
}

export function addPending(state, origin, id, key) {
  const storage = scope(state, origin);
  const pending = read(storage);
  if (pending.has(id) && pending.get(id) !== key) return 'Remove the saved entry before changing its key.';
  if (pending.size >= 1000 && !pending.has(id)) return 'Your local contact list is full.';
  pending.set(id, key);
  localStorage.setItem(storage, JSON.stringify([...pending]));
  return '';
}

export function removePending(state, origin, id, key) {
  const storage = scope(state, origin);
  const entries = read(storage);
  if (entries.get(id) !== key) return false;
  entries.delete(id);
  localStorage.setItem(storage, JSON.stringify([...entries]));
  return true;
}

export function showPending(state, origin) {
  const list = document.querySelector('#pending-contacts');
  if (!list) return;
  list.replaceChildren();
  try {
    const storage = scope(state, origin);
    const approvals = state.contactApprovals;
    const approved = approvals?.token === state.session ? approvals.contacts : null;
    for (const [id, key] of read(storage)) {
      const listed = approved?.some(contact => contact.identity === id);
      const row = document.createElement('div');
      const label = document.createElement('p');
      label.textContent = id + (listed ? ' · Local copy · See contact list above' : ' · Saved here · Network approval unconfirmed');
      const card = document.createElement('input');
      card.readOnly = true;
      card.value = id + ' ' + key;
      card.setAttribute('aria-label', 'Contact details for ' + id);
      card.addEventListener('click', () => card.select());
      const action = document.createElement('button');
      action.type = 'button';
      action.hidden = Boolean(listed);
      const localOnly = state.walletOnly && !document.querySelector('#contact-device');
      action.textContent = localOnly ? 'Copy contact details' : 'Review contact';
      action.addEventListener('click', async () => {
        if (localOnly) {
          card.select();
          try {
            await navigator.clipboard.writeText(card.value);
            action.textContent = 'Copied';
          } catch { action.textContent = 'Select and copy the details above'; }
        } else {
          fillContact(document.querySelector('#contact-form'), id, key);
        }
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Remove local entry';
      remove.addEventListener('click', () => {
        try {
          if (scope(state, origin) !== storage) return;
          if (!removePending(state, origin, id, key)) return showPending(state, origin);
          row.remove();
        } catch { label.textContent = 'Could not remove the local entry.'; }
      });
      row.append(label, card, action, remove);
      list.append(row);
    }
  } catch { list.textContent = 'Saved contacts are unavailable in this browser.'; }
}

export function fillContact(form, id, key) {
  const disclosure = form.closest('details');
  if (disclosure) disclosure.open = true;
  form.elements.identity.value = id;
  form.elements.key.value = key;
  form.elements.identity.dispatchEvent(new Event('input', { bubbles: true }));
  form.elements.identity.focus();
}

