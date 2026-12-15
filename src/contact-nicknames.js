// Presentation only. Never attach a nickname to a contact, message or API object.
const peerPattern = /^[a-z0-9_-]{3,32}$/;
const forbidden = /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u;

function storageKey(state, origin, peer) {
  if (!state.session || !(state.sessionExpires * 1000 > Date.now()) ||
      !state.identity || !origin || !/^0x[0-9a-f]{40}$/i.test(state.wallet) ||
      state.sessionWallet?.toLowerCase() !== state.wallet.toLowerCase() ||
      typeof peer !== 'string' || !peerPattern.test(peer) || peer === state.identity) return null;
  return 'nulladit:nickname:v1:' + JSON.stringify([origin, 324, state.wallet.toLowerCase(), state.identity, peer]);
}

function valid(name) {
  return typeof name === 'string' && /[^\p{White_Space}\p{Default_Ignorable_Code_Point}]/u.test(name) && !forbidden.test(name) &&
    Array.from(name).length <= 40;
}

export function nickname(state, origin, peer) {
  const key = storageKey(state, origin, peer);
  if (!key) return '';
  try {
    const value = localStorage.getItem(key);
    return valid(value) ? value : '';
  } catch { return ''; }
}

export function forgetNickname(state, origin, peer) {
  const key = storageKey(state, origin, peer);
  if (key) localStorage.removeItem(key);
}

// A confirmed loss of approval clears the label. A failed refresh says nothing.
export function removeWithdrawnNicknames(state, origin, contacts) {
  for (const contact of contacts) {
    if (contact?.mutual !== false) continue;
    try { forgetNickname(state, origin, contact.identity); }
    catch { /* Unavailable local storage must not interrupt contact loading. */ }
  }
}

function mutual(state, approvals, peer) {
  if (!approvals || approvals !== state.contactApprovals || approvals.token !== state.session ||
      approvals.pending || approvals.message || !Array.isArray(approvals.contacts)) return false;
  const rows = approvals.contacts.filter(item => item.identity === peer);
  return rows.length === 1 && rows[0].mutual === true;
}

export function saveNickname(state, origin, approvals, peer, input) {
  const key = storageKey(state, origin, peer);
  if (!key || !mutual(state, approvals, peer)) throw Error('Refresh approvals before saving.');
  const value = input.trim().normalize('NFC');
  if (!valid(value)) throw Error('Enter a nickname of 1 to 40 characters without control characters.');
  try { localStorage.setItem(key, value); }
  catch { throw Error('This browser could not save the nickname. Check site storage.'); }
}

// Keep the actual ID visible and leave routing attributes untouched.
export function paintNicknames(state, origin) {
  for (const el of document.querySelectorAll('[data-contact], [data-snapshot-peer], [data-chat-peer], [data-contact-name]')) {
    const peer = el.dataset.contact || el.dataset.snapshotPeer || el.dataset.chatPeer || el.dataset.contactName;
    if (!peer) continue;
    const value = nickname(state, origin, peer);
    if (!value) { el.textContent = peer; continue; }
    const label = document.createElement('span');
    label.className = 'local-contact-name';
    label.translate = false;
    const alias = document.createElement('bdi');
    alias.textContent = value;
    const id = document.createElement('small');
    id.textContent = peer;
    label.append(alias, id);
    el.replaceChildren(label);
  }
}

export function nicknameEditor(state, origin, approvals, peer, { showAlias = true } = {}) {
  const key = storageKey(state, origin, peer);
  if (!key || !mutual(state, approvals, peer)) return null;
  const editor = document.createElement('div');
  editor.className = 'nickname-editor';
  editor.translate = false;
  const current = () => editor.isConnected && key === storageKey(state, origin, peer) &&
    mutual(state, approvals, peer);
  const button = (label, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', fn);
    return b;
  };
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  function display(note = '') {
    const value = nickname(state, origin, peer);
    const edit = button(value ? 'Edit nickname' : 'Add nickname', () => {
      if (!current()) return;
      const label = document.createElement('label');
      label.textContent = 'Private nickname for ' + peer;
      const input = document.createElement('input');
      input.type = 'text';
      input.dir = 'auto';
      input.maxLength = 80;
      input.autocomplete = 'off';
      input.autocapitalize = 'off';
      input.spellcheck = false;
      input.setAttribute('autocorrect', 'off');
      input.placeholder = 'Up to 40 characters';
      input.value = value;
      label.append(input);
      const hint = document.createElement('small');
      hint.textContent = 'Saved only in this browser profile. Anyone using this profile may see it.';
      const cancel = () => { display(); editor.querySelector('button').focus(); };
      const save = () => {
        if (!current()) return;
        try { saveNickname(state, origin, approvals, peer, input.value); }
        catch (error) { status.textContent = error.message; return; }
        paintNicknames(state, origin);
        display('Saved in this browser.');
        editor.querySelector('button').focus();
      };
      input.addEventListener('keydown', event => {
        if (event.isComposing) return;
        if (event.key === 'Enter') { event.preventDefault(); save(); }
        if (event.key === 'Escape') cancel();
      });
      status.textContent = '';
      editor.replaceChildren(label, hint, button('Save nickname', save), button('Cancel', cancel));
      if (value) editor.append(button('Remove nickname', () => {
        if (!current()) return;
        try { forgetNickname(state, origin, peer); }
        catch { status.textContent = 'This browser could not remove the nickname.'; return; }
        paintNicknames(state, origin);
        display('Nickname removed.');
        editor.querySelector('button').focus();
      }));
      editor.append(status);
      input.focus();
    });
    edit.setAttribute('aria-label', edit.textContent + ' for ' + peer);
    status.textContent = note;
    editor.replaceChildren();
    if (showAlias && value) {
      const alias = document.createElement('bdi');
      alias.textContent = value;
      editor.append(alias);
    }
    editor.append(edit, status);
  }
  display();
  return editor;
}

