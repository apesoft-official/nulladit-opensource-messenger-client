import { observeEra, decodeBody, compareMessages } from './message-order.js';
import { NulladitClient, MAX_MESSAGE_CHARACTERS } from './api.js';
import { loadIdentity } from './key-storage.js';
import { exportPublicKeys, encryptMessage } from './crypto.js';
import { sealHistoryRecovery, openHistoryRecovery, base64DecodedLength } from './history-recovery.js';
import { nodeBase } from './session-auth.js';

let contacts = new Map(), history = [], selected = '', feedback = '', busy = false, publicKey = '', balance = '';
let contactScope = '';
let pollTimer = null, pollSession = null, pollInFlight = false, pollGeneration = 0;
let archiveLoaded = false, activityVersion = 0, retryAt = 0, lastSyncError = '';
const POLL_MS = 5000;
let lastRenderedContact = '';
function stopPolling() {
  if (pollTimer !== null) clearTimeout(pollTimer);
  pollTimer = null; pollSession = null; pollGeneration++; pollInFlight = false;
  archiveLoaded = false; retryAt = 0; lastSyncError = ''; lastRenderedContact = '';
}
function archiveKey() { return contactScope + ':sent-ciphertext'; }
const validSequence = n => Number.isSafeInteger(n) && n >= 0;
function ordered(items) {
  return [...items].sort(compareMessages);
}
function nodeLabel() {
  const url=nodeBase();
  return url.origin==='https://node.nulladit.org' ? 'Apesoft Frankfurt 001' : url.host;
}
function receiptLabel(m) {
  return 'Via '+nodeLabel()+(m.mine?' · Accepted':'')+(m.order ? ' · Era block '+m.order.height : ' · Legacy history (block unknown)');
}
function readArchive() {
  const entries = JSON.parse(localStorage.getItem(archiveKey()) || '[]');
  if (!Array.isArray(entries) || entries.length > 5000) throw Error('Invalid local sent archive');
  return entries;
}
async function saveSent(api, peer, message, sequence, scope, order) {
  const keys = await exportPublicKeys(api.keys);
  const sealed = await encryptMessage(keys.encryption_public, JSON.stringify({peer,text:message,sequence,order}), api.identity, api.identity);
  const key=scope+':sent-ciphertext';
  const append = () => {
    const entries=JSON.parse(localStorage.getItem(key)||'[]');
    if (!Array.isArray(entries)||entries.length>=5000) throw Error('Message accepted, but local sent archive unavailable or full');
    localStorage.setItem(key,JSON.stringify([...entries,sealed]));
  };
  if (navigator.locks?.request) await navigator.locks.request(key,append);
  else append();
}
function paintConversation() {
  const body = document.querySelector('.message-layout .chat-body');
  if (!body) return;
  const nearBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 80;
  const offset = body.scrollTop;
  const fragment = document.createDocumentFragment();
  for (const m of history.filter(m=>m.peer===selected)) {
    const row = document.createElement('div');
    row.className = 'message' + (m.mine ? ' mine' : '');
    const bubble = document.createElement('div'); bubble.className = 'bubble'; bubble.textContent = m.text;
    const receipt = document.createElement('div'); receipt.className = 'receipt';
    receipt.textContent = receiptLabel(m);
    row.append(bubble,receipt); fragment.append(row);
  }
  if (history.some(m=>m.peer===selected&&!m.order)) { const p=document.createElement('p'); p.textContent='Earlier messages have no recorded Era block.'; fragment.prepend(p); }
  if (!selected) { const p=document.createElement('p'); p.textContent='Select a conversation, or add a contact in Whitelist.'; fragment.append(p); }
  body.replaceChildren(fragment);
  body.scrollTop = nearBottom ? body.scrollHeight : offset;
}
async function synchronize(api, active) {
  if (!archiveLoaded) {
    const saved = [];
    for (const envelope of readArchive()) {
      if (!active()) return;
      try {
        const item=JSON.parse(await api.decrypt(envelope));
        if (typeof item.peer==='string' && typeof item.text==='string' && Array.from(item.text).length <= MAX_MESSAGE_CHARACTERS && contacts.has(item.peer))
          saved.push({peer:item.peer,text:item.text,order:item.order,mine:true,sequence:validSequence(item.sequence)?item.sequence:null});
      } catch { /* corrupt local archive entry is not trusted */ }
    }
    if (!active()) return;
    history=ordered([...saved,...history.filter(m=>!m.mine)]); archiveLoaded=true; paintConversation();
  }
  if (!active()) return;
  const result=await api.inbox();
  if (!Array.isArray(result.messages)) throw Error('Invalid inbox response');
  const incoming=[];
  const sequences=result.sequences;
  const hasSequence=Array.isArray(sequences)&&sequences.length===result.messages.length&&sequences.every(validSequence)&&new Set(sequences).size===sequences.length;
  for (const [i,envelope] of result.messages.entries()) {
    if (!active()) return;
    if (!contacts.has(envelope.sender)) continue;
    try { const {text,order}=decodeBody(await api.decrypt(envelope)); if (Array.from(text).length > MAX_MESSAGE_CHARACTERS) continue; incoming.push({peer:envelope.sender,mine:false,text,order,sequence:hasSequence?sequences[i]:null}); }
    catch { /* individual corrupt envelopes must not block other messages */ }
  }
  if (!active()) return;
  const next=ordered([...history.filter(m=>m.mine),...incoming]);
  if (JSON.stringify(next)!==JSON.stringify(history)) {history=next;paintConversation();}
}
function startPolling(state, validateSessionWallet) {
  if (pollSession===state.session) return;
  stopPolling();
  pollSession=state.session;
  const token=state.session, identity=state.identity, generation=pollGeneration;
  const active=()=>generation===pollGeneration && state.session===token && state.sessionExpires*1000>Date.now();
  const tick=async()=>{
    if (!active()) return;
    try {
      if (!busy && !pollInFlight && navigator.onLine && !document.hidden && state.tab==='messages' && Date.now()>=retryAt) {
        pollInFlight=true;
        if (validateSessionWallet && !(await validateSessionWallet(token))) return;
        if (!active()) return;
        const record=await loadIdentity(identity);
        if (!active() || !record?.keys || busy) return;
        const verifyWallet = validateSessionWallet ? () => validateSessionWallet(token) : null;
        const api=new NulladitClient(nodeBase().origin,identity,record.keys,token,verifyWallet);
        const version=activityVersion;
        await synchronize(api,()=>active()&&!busy&&version===activityVersion);
        if (active()) { lastSyncError=''; const el=document.querySelector('#auto-inbox-status'); if(el)el.textContent='Inbox updates automatically'; }
      }
    } catch(e) {
      if(active()) {
        retryAt=Date.now()+60000;
        lastSyncError='Automatic inbox paused; retrying shortly';
        const el=document.querySelector('#auto-inbox-status'); if(el)el.textContent=lastSyncError;
      }
    } finally {
      if(active()) {pollInFlight=false;pollTimer=setTimeout(tick,POLL_MS);}
    }
  };
  pollTimer=setTimeout(tick,0);
}
function storageScope(state) {
  if (!state.session || !state.identity || !/^0x[0-9a-f]{40}$/i.test(state.wallet || '')) return '';
  return 'nulladit:verified-contacts:v1:' + nodeBase().origin + ':324:' + state.wallet.toLowerCase() + ':' + state.identity;
}
function restoreContacts(state) {
  const scope = storageScope(state);
  if (scope === contactScope) return;
  contacts.clear(); history = []; selected = ''; publicKey = '';
  contactScope = scope;
  if (!scope) return;
  try {
    const saved = JSON.parse(localStorage.getItem(scope) || '[]');
    if (!Array.isArray(saved) || saved.length > 1000) throw Error('Invalid stored contacts');
    for (const entry of saved) {
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      const [id,key] = entry;
      if (typeof id === 'string' && /^[a-z0-9_-]{3,32}$/.test(id) && id !== state.identity &&
          typeof key === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(key) && atob(key).length === 32) contacts.set(id,key);
    }
    selected = contacts.keys().next().value || '';
  } catch { contacts.clear(); selected = ''; feedback = 'Saved contacts could not be restored'; }
}
function persistContacts() {
  if (!contactScope) throw Error('Authenticated contact storage unavailable');
  localStorage.setItem(contactScope, JSON.stringify([...contacts]));
}
export function resetMessenger() {
  stopPolling();
  contactScope = '';
  contacts.clear(); history = []; selected = ''; feedback = ''; busy = false; publicKey = ''; balance = '';
}
export function recoveryView(canExport) {
  return `<details class="card"><summary>Encrypted history backup</summary>
    <p>Use a recovery passphrase of at least 16 characters. Keep the passphrase separately from the file. Anyone with both can read the saved messages.</p>
    <label>Recovery passphrase <input type="password" id="history-secret" autocomplete="off" maxlength="512"></label>
    ${canExport ? '<button type="button" id="history-save">Save readable messages to encrypted file</button>' : ''}
    ${canExport ? '<button type="button" id="history-upload">Back up readable messages to my gateway</button>' : ''}
    <button type="button" id="history-download">Read my gateway backup</button>
    <button type="button" id="history-delete">Delete my gateway backup</button>
    <label>Open encrypted history file <input type="file" id="history-file" accept=".json,application/json"></label>
    <p id="history-result" role="status"></p><div id="history-preview"></div></details>`;
}

export function bindRecovery(state, validateWallet) {
  const secret = document.querySelector('#history-secret');
  if (!secret) return;
  const result = document.querySelector('#history-result');
  const preview = document.querySelector('#history-preview');
  const token = state.session, account = state.identity;
  const active = () => secret.isConnected && token && state.session === token &&
    state.identity === account && state.sessionExpires * 1000 > Date.now();
  async function run(action) {
    const passphrase = secret.value;
    secret.value = '';
    preview.replaceChildren();
    try {
      if (!active() || !await validateWallet(token) || !active()) return;
      await action(passphrase);
    } catch (error) {
      if (active()) result.textContent = error.message || 'Recovery failed';
    }
  }
  async function gateway(operation, fields = {}) {
    if (!active() || !await validateWallet(token) || !active()) throw Error('Session expired');
    const response = await fetch(new URL('/history/' + operation, nodeBase()), {
      method: 'POST', credentials: 'include', redirect: 'error', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...fields, session_token: token }), signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw Error('Gateway backup request failed (' + response.status + ').');
    const data = await response.json();
    if (!active() || !Number.isSafeInteger(data.revision) || data.revision < 0) throw Error('Invalid backup response');
    return data;
  }
  function snapshot() {
    if (!archiveLoaded || !history.length) throw Error('Refresh your inbox and wait for readable messages before saving.');
    return history.map(({ peer, mine, text, sequence }) => ({ peer, mine, text, sequence: sequence ?? null }));
  }
  function show(messages) {
    const rows = document.createDocumentFragment();
    for (const message of messages) {
      const row = document.createElement('p');
      row.textContent = (message.mine ? 'To ' : 'From ') + message.peer + ': ' + message.text;
      rows.append(row);
    }
    preview.replaceChildren(rows);
    result.textContent = 'Opened ' + messages.length + ' archived messages for this session.';
  }
  document.querySelector('#history-upload')?.addEventListener('click', () => run(async passphrase => {
    const messages = snapshot();
    const previous = await gateway('read');
    if (previous.package) throw Error('A gateway backup already exists. Save a copy before deleting or replacing it.');
    const sealed = await sealHistoryRecovery({account, revision: previous.revision + 1, messages, recoverySecret: passphrase});
    if (base64DecodedLength(sealed.ciphertext) > 47000) throw Error('This backup exceeds gateway capacity. Save it to an encrypted file.');
    await gateway('save', {previous_revision: previous.revision, package: sealed});
    if (active()) result.textContent = 'Encrypted backup saved to your gateway.';
  }));
  document.querySelector('#history-download').addEventListener('click', () => run(async passphrase => {
    const stored = await gateway('read');
    if (!stored.package) throw Error('No gateway backup found for this account.');
    if (stored.package.revision !== stored.revision) throw Error('Backup revision mismatch');
    const messages = await openHistoryRecovery(stored.package, {account, recoverySecret: passphrase, minimumRevision: stored.revision});
    if (active()) show(messages);
  }));
  document.querySelector('#history-delete').addEventListener('click', () => run(async () => {
    const stored = await gateway('read');
    if (!stored.package) throw Error('No gateway backup found for this account.');
    if (!active() || !window.confirm('Permanently delete this encrypted backup from the gateway?')) return;
    await gateway('delete', {previous_revision: stored.revision});
    if (active()) result.textContent = 'Gateway backup deleted.';
  }));
  document.querySelector('#history-save')?.addEventListener('click', () => run(async passphrase => {
    const messages = snapshot();
    const sealed = await sealHistoryRecovery({ account, revision: 1, messages, recoverySecret: passphrase });
    if (!active()) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(sealed)], {type:'application/json'}));
    const link = document.createElement('a');
    link.download = 'nulladit-encrypted-history.json'; link.href = url; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    result.textContent = 'Saved ' + messages.length + ' readable messages.';
  }));
  document.querySelector('#history-file').addEventListener('change', event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    void run(async passphrase => {
      if (file.size > 12 * 1024 * 1024) throw Error('History file is too large.');
      const sealed = JSON.parse(await file.text());
      const messages = await openHistoryRecovery(sealed, {account, recoverySecret: passphrase});
      if (!active()) return;
      show(messages);
    });
  });
}

export function messengerView(state, esc) {
  restoreContacts(state);
  const disabled = busy ? 'disabled' : '';
  const picker = [...contacts.keys()].map(id=>`<button class="contact" data-contact="${esc(id)}" ${disabled}>${esc(id)}</button>`).join('');
  if (state.tab === 'contacts') return `<aside class="contact-panel">
      <h2>Whitelist</h2>
      <p>Your permanent account ID: <strong>${esc(state.identity)}</strong></p>
      <button type="button" id="show-key" aria-controls="public-key-output" ${disabled} aria-expanded="${Boolean(publicKey)}">${publicKey ? 'Hide my public encryption key' : 'Show my public encryption key'}</button>
      <p id="public-key-output" aria-live="polite" style="overflow-wrap:anywhere">${esc(publicKey)}</p>
      <p>Share your ID and public encryption key with your contact through a trusted channel. To add them, enter the details they share with you. Both of you must approve each other.</p>
      <form id="contact-form" class="contact-form">
        <label for="contact-permanent-id">Their permanent account ID</label>
        <input id="contact-permanent-id" name="identity" placeholder="Paste their account ID" required maxlength="32">
        <label for="contact-public-key">Their public encryption key</label>
        <input id="contact-public-key" name="key" placeholder="Paste their public encryption key" required maxlength="44">
        <label><input type="checkbox" name="verified" required> I verified this key independently</label>
        <button ${disabled}>Approve contact</button>
      </form>
      ${picker}
      ${selected ? `<button id="withdraw-contact" ${disabled}>Withdraw approval for ${esc(selected)}</button>` : ''}
      <p role="status">${esc(feedback)}</p></aside>`;
  return `<div class="message-layout">
    <aside class="contact-panel" style="overflow:auto">
      <h2>Messages</h2>
      ${picker}
      <button id="refresh-inbox" ${disabled}>Refresh inbox</button>
      ${recoveryView(true)}
      <p role="status">${esc(feedback)}</p><p id="auto-inbox-status" role="status">${esc(lastSyncError || "Inbox updates automatically")}</p>
    </aside>
    <section class="chat-panel">
      <header class="chat-head"><h2>${esc(selected || 'Select a contact')}</h2></header>
      <div class="chat-body">
        ${history.some(m=>m.peer===selected&&!m.order)?'<p>Earlier messages have no recorded Era block.</p>':''}
        ${history.filter(m=>m.peer===selected).map(m=>`<div class="message ${m.mine?'mine':''}"><div class="bubble">${esc(m.text)}</div><div class="receipt">${esc(receiptLabel(m))}</div></div>`).join('')}
        ${!selected ? '<p>Select a conversation, or add a contact in Whitelist.</p>' : ''}
      </div>
      <form class="composer" id="composer"><input name="message" aria-label="Message (maximum 500 Unicode characters)" maxlength="${MAX_MESSAGE_CHARACTERS * 2}" placeholder="Message (max 500 characters)" ${!selected||busy?'disabled':''} required><button ${!selected||busy?'disabled':''}>Send</button></form>
    </section></div>`;
}
export function bindMessenger(state, render, validateSessionWallet) {
  startPolling(state, validateSessionWallet);
  const chatBody=document.querySelector('.message-layout .chat-body');
  if(chatBody && lastRenderedContact!==selected) {
    chatBody.scrollTop=chatBody.scrollHeight;
    lastRenderedContact=selected;
  }
  const on=(id,event,fn)=>document.querySelector(id)?.addEventListener(event,fn);
  const task=async work=>{
    if(busy||!state.session)return;
    const token=state.session, identity=state.identity;
    const active=()=>state.session===token && state.sessionExpires*1000>Date.now();
    const verifyWallet = validateSessionWallet ? () => validateSessionWallet(token) : null;
    activityVersion++; busy=true;feedback='';render();
    try {
      if (verifyWallet && !(await verifyWallet())) return;
      if (!active()) return;
      const record=await loadIdentity(identity);
      if(!active()||!record?.keys)throw new Error('Session or local device keys unavailable');
      const api=new NulladitClient(nodeBase().origin,identity,record.keys,token,verifyWallet);
      await work(api,active);
    } catch(e){if(active())feedback=e.message||'Request failed';}
    finally{if(active()){busy=false;render();}}
  };
  on('#show-key','click',async event => {
    event.preventDefault();
    const button = event.currentTarget;
    const output = document.querySelector('#public-key-output');
    const token = state.session;
    const identity = state.identity;
    const active = () => button.isConnected && state.session === token &&
      state.identity === identity && state.sessionExpires * 1000 > Date.now();
    if (!output || !token || !active()) return;
    if (publicKey) {
      publicKey = '';
      output.textContent = '';
      button.textContent = 'Show my public encryption key';
      button.setAttribute('aria-expanded', 'false');
      return;
    }
    button.disabled = true;
    output.textContent = 'Loading your public encryption key…';
    try {
      if (validateSessionWallet && !(await validateSessionWallet(token))) return;
      if (!active()) return;
      const record = await loadIdentity(identity);
      let encryptionKey;
      if (record?.keys?.encryption?.publicKey) {
        encryptionKey = (await exportPublicKeys(record.keys)).encryption_public;
      } else {
        const response = await fetch(new URL('/contacts', nodeBase()), {
          method: 'POST', credentials: 'include', cache: 'no-store', redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_token: token }),
          signal: AbortSignal.timeout(15000)
        });
        if (!response.ok) throw Error('Frankfurt could not load your registered public key. Try again.');
        const account = await response.json();
        if (account.identity !== identity) throw Error('Frankfurt returned a different account.');
        encryptionKey = account.encryption_public;
      }
      if (typeof encryptionKey !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(encryptionKey) ||
          btoa(atob(encryptionKey)) !== encryptionKey) {
        throw Error('Your registered public encryption key is unavailable from this browser and Frankfurt.');
      }
      if (!active()) return;
      publicKey = encryptionKey;
      output.textContent = publicKey;
      button.textContent = 'Hide my public encryption key';
      button.setAttribute('aria-expanded', 'true');
    } catch (error) {
      if (active()) output.textContent = error?.message || 'Could not read the public encryption key.';
    } finally {
      if (active()) button.disabled = false;
    }
  });
  on('#contact-form','submit',event=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const id=String(data.get('identity')).trim().toLowerCase().replaceAll(' ','-'),key=String(data.get('key')).trim();
    const verified = data.has('verified');
    task(async(api,active)=>{
      if(!/^[a-z0-9_-]{3,32}$/.test(id)||id===api.identity||!verified||! /^[A-Za-z0-9+/]{43}=$/.test(key)||atob(key).length!==32)throw new Error('Valid independently verified contact key required');
      if(contacts.has(id)&&contacts.get(id)!==key)throw new Error('Withdraw approval before replacing a trusted key');
      const result=await api.setContact(id);
      if(result.accepted!==true)throw new Error('Approval not confirmed');
      if(active()){contacts.set(id,key);selected=id;persistContacts();archiveLoaded=false;feedback='Approval accepted and saved on this device. Your contact must also approve you.';}
    });
  });
  document.querySelectorAll('[data-contact]').forEach(b=>b.addEventListener('click',()=>{if(!busy){selected=b.dataset.contact;render();}}));
  on('#withdraw-contact','click',()=>{
    const id=selected;
    if (!id) return;
    const confirmed = window.confirm(
      'Are you sure you want to withdraw message acceptance from "' + id + '"?\n\n' +
      'You will stop accepting messages from this account. They might be notified that you withdrew approval.'
    );
    if (!confirmed) return;
    task(async(api,active)=>{
    const result=await api.setContact(id,false);
    if(result.accepted!==true)throw new Error('Withdrawal not confirmed');
    if(active()){contacts.delete(id);persistContacts();history=history.filter(m=>m.peer!==id);selected='';feedback='Approval withdrawn';}
  });});
  on('#composer','submit',event=>{
    event.preventDefault();const message=String(new FormData(event.currentTarget).get('message')),id=selected,key=contacts.get(id);
    task(async(api,active)=>{
      if(!key||!message.trim())throw new Error('Valid message and approved contact required');
      if(Array.from(message).length>MAX_MESSAGE_CHARACTERS)throw new Error('Messages are limited to '+MAX_MESSAGE_CHARACTERS+' characters');
      if (!archiveLoaded) await synchronize(api,active);
      if (!active()) return;
      const scope=contactScope;
      const order = await observeEra(state.walletProvider);
      if (!active()) return;
      const result=await api.send(id,key,message,order);
      if(result.accepted!==true)throw new Error('Gateway acceptance not confirmed');
      const sequence=validSequence(result.index)?result.index:null;
      if(active()){history=ordered([...history,{peer:id,mine:true,text:message,sequence,order}]);feedback=sequence===null?'Gateway accepted ciphertext, but did not return a valid sequence':'Gateway accepted ciphertext';}
      try { await saveSent(api,id,message,sequence,scope,order); }
      catch { if(active()) feedback='Message accepted by node, but local history could not be saved. Do not resend automatically.'; }
    });
  });
  on('#refresh-inbox','click',()=>task(async(api,active)=>{ await synchronize(api,active); if(active())feedback='Inbox refreshed'; }));
}
