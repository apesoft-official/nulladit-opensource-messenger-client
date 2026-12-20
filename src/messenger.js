import {usesAurora, canEnrollContacts, mountContactDevice, closeContactDevice,
  canRotateKeys, mountKeyRotation, closeKeyRotation} from './aurora-client.js';
import { addPending, fillContact, showPending } from './pending-contacts.js';
import { messageBadge, messageProfile } from './message-badge.js';
import { forgetNickname, paintNicknames } from './contact-nicknames.js';
import { observeEra, decodeBody, compareMessages } from './message-order.js';
import { NulladitClient, MAX_MESSAGE_CHARACTERS } from './api.js';
import { loadIdentity } from './key-storage.js';
import { exportPublicKeys, encryptMessage } from './crypto.js';
import { nodeBase } from './session-auth.js';
import { chatHistoryTransfer } from './chat-history.js';

let contacts = new Map(), history = [], selected = '', feedback = '', busy = false, balance = '';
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
  return url.origin==='https://node.nulladit.org' ? 'Apesoft gateway' : url.host;
}
function receiptLabel(m) {
  return 'Via '+nodeLabel()+(m.mine?' · Accepted':'')+(m.order ? ' · Era block '+m.order.height : ' · Legacy history (block unknown)');
}
function readArchive() {
  const entries = JSON.parse(localStorage.getItem(archiveKey()) || '[]');
  if (!Array.isArray(entries) || entries.length > 5000) throw Error('Invalid local sent archive');
  return entries;
}
async function saveSent(api, peer, message, sequence, scope, order, profile) {
  const keys = await exportPublicKeys(api.keys);
  const sealed = await encryptMessage(keys.encryption_public, JSON.stringify({peer,text:message,sequence,order,profile}), api.identity, api.identity);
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
    const bubble = document.createElement('div'); bubble.className = 'bubble'; bubble.innerHTML = messageBadge(m.profile); bubble.append(m.text);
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
          saved.push({peer:item.peer,profile:item.profile,text:item.text,order:item.order,mine:true,sequence:validSequence(item.sequence)?item.sequence:null});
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
    try { const {text,order}=decodeBody(await api.decrypt(envelope)); if (Array.from(text).length > MAX_MESSAGE_CHARACTERS) continue; incoming.push({peer:envelope.sender,profile:messageProfile(envelope),mine:false,text,order,sequence:hasSequence?sequences[i]:null}); }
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
  contacts.clear(); history = []; selected = '';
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
  closeContactDevice();
  closeKeyRotation();
  stopPolling();
  contactScope = '';
  contacts.clear(); history = []; selected = ''; feedback = ''; busy = false; balance = '';
}
function contactPicker(esc, disabled) {
  return [...contacts.keys()].map(id=>`<button class="contact" data-contact="${esc(id)}" ${disabled}>${esc(id)}</button>`).join('');
}
function savedContacts(state, esc, disabled, unlocked = false) {
  return `${contactPicker(esc,disabled)}
      ${contacts.has(selected) ? `<details class="saved-contact-key">
        <summary>Saved contact key · ${esc(selected)}</summary>
        <code dir="ltr" translate="no">${esc(contacts.get(selected).match(/.{4}/g).join(' '))}</code>
      </details>` : ''}
      ${selected && (!state.walletOnly || unlocked) ? `<button id="withdraw-contact" ${disabled}>Withdraw approval for ${esc(selected)}</button>` : ''}`;
}
export function messengerView(state, esc) {
  restoreContacts(state);
  const disabled = busy ? 'disabled' : '';
  if (state.tab === 'contacts') return `<aside class="contact-panel contacts-directory">
      <header class="contacts-heading"><h2>Contacts</h2><button type="button" id="refresh-approvals" class="secondary">Refresh approvals</button></header>
      ${state.walletOnly && canEnrollContacts && state.walletKind !== 'phantom' ? `<section class="contacts-disclosure">
        <h3>Use this browser</h3>
        <p>Unlock your device and confirm any new enrollment with your account wallet. No payment is required. Earlier messages stay on the original device.</p>
        <div id="contact-device"></div></section>` : ''}
      <div id="approval-status" role="status">Checking approvals…</div>
      <details class="contacts-disclosure"><summary>My account and public key</summary>
      <p>Your permanent account ID: <strong>${esc(state.identity)}</strong></p>
      <button type="button" id="show-key" aria-controls="public-key-output" ${disabled} aria-expanded="false">Show my public encryption key</button>
      <p id="public-key-output" aria-live="polite" style="overflow-wrap:anywhere"></p>
      </details>
      <details class="contacts-disclosure" id="add-contact-details"><summary>Add contact</summary>
      ${state.walletOnly ? '<p id="contact-device-note">Save their ID and public key in this browser. For network approval, copy their details and paste them into the ID field in Whitelist on your registered browser.</p>' :
        '<p>Enter their ID and public key or paste both into the ID field. Both people must approve each other.</p>'}
      <form id="contact-form" class="contact-form" autocomplete="off" novalidate>
        <label for="contact-permanent-id">Their permanent account ID</label>
        <input id="contact-permanent-id" name="identity" placeholder="Paste their NULLADIT account ID" required autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next" aria-describedby="contact-status" ${disabled}>
        <label for="contact-public-key">Their public encryption key</label>
        <input id="contact-public-key" name="key" placeholder="Paste their public encryption key" required autocapitalize="off" autocorrect="off" spellcheck="false" aria-describedby="contact-status" ${disabled}>
        <label><input type="checkbox" name="verified" required ${disabled}> I verified this key independently</label>
        <button type="submit" ${disabled}>${state.walletOnly ? (canEnrollContacts ? 'Save for later' : 'Add contact') : 'Approve contact'}</button>
      </form>
      </details>
      <p id="contact-status" role="status">${esc(feedback)}</p>
      <details class="contacts-disclosure"><summary>Browser-local pending contacts</summary><div id="pending-contacts"></div></details>
      <details class="contacts-disclosure"><summary>Saved keys and withdrawal</summary><div id="saved-contacts">${savedContacts(state, esc, disabled)}</div></details>
      ${canRotateKeys && state.walletKind !== 'phantom' ? '<section class="contacts-disclosure"><h3>Account security</h3><div id="key-rotation"></div></section>' : ''}</aside>`;
  return `<div class="message-layout">
    <aside class="contact-panel" style="overflow:auto">
      <h2>Messages</h2>
      ${contactPicker(esc,disabled)}
      <button id="refresh-inbox" ${disabled}>Refresh inbox</button>
      <p role="status">${esc(feedback)}</p><p id="auto-inbox-status" role="status">${esc(lastSyncError || "Inbox updates automatically")}</p>
    </aside>
    <section class="chat-panel">
      <header class="chat-head">
        <h2 data-chat-peer="${esc(selected)}">${esc(selected || 'Select a contact')}</h2>
        ${chatHistoryTransfer}
      </header>
      <div class="chat-body">
        ${history.some(m=>m.peer===selected&&!m.order)?'<p>Earlier messages have no recorded Era block.</p>':''}
        ${history.filter(m=>m.peer===selected).map(m=>`<div class="message ${m.mine?'mine':''}"><div class="bubble">${messageBadge(m.profile)}${esc(m.text)}</div><div class="receipt">${esc(receiptLabel(m))}</div></div>`).join('')}
        ${!selected ? '<p>Select a conversation, or add a contact in Whitelist.</p>' : ''}
      </div>
      <form class="composer" id="composer"><input name="message" aria-label="Message (maximum 500 Unicode characters)" maxlength="${MAX_MESSAGE_CHARACTERS * 2}" placeholder="Message (max 500 characters)" ${!selected||busy?'disabled':''} required><button ${!selected||busy?'disabled':''}>Send</button></form>
    </section></div>`;
}
export function bindMessenger(state, render, validateSessionWallet, refreshApprovals, esc, onRotated, onUncertain) {
  if (!usesAurora && !state.walletOnly) startPolling(state, validateSessionWallet);
  const chatBody=document.querySelector('.message-layout .chat-body');
  if(chatBody && lastRenderedContact!==selected) {
    chatBody.scrollTop=chatBody.scrollHeight;
    lastRenderedContact=selected;
  }
  const on=(id,event,fn)=>document.querySelector(id)?.addEventListener(event,fn);
  const saved = document.querySelector('#saved-contacts');
  const status = document.querySelector('#contact-status');
  const form = document.querySelector('#contact-form');
  let device = null;
  const root = document.querySelector('#contact-device');
  if (root) document.querySelector('#contact-device-note').textContent =
    'Unlock this browser to approve a contact, or save their details for later.';
  if (root) mountContactDevice(root, state, validateSessionWallet, api => {
    device = api;
    root.dataset.ready = 'true';
    showPending(state, nodeBase().origin);
    document.querySelector('#contact-device-note').textContent =
      'Verify their ID and public key. Both people must approve each other.';
    form.querySelector('button[type="submit"]').textContent = 'Approve contact';
    document.querySelector('#add-contact-details').open = true;
    updateSaved();
  });
  const rotation = document.querySelector('#key-rotation');
  if (rotation) mountKeyRotation(rotation, state, validateSessionWallet, onRotated, onUncertain);
  function report(message) {
    feedback = message;
    status.textContent = message;
    status.scrollIntoView({block:'nearest'});
  }
  function updateSaved() {
    saved.innerHTML = savedContacts(state, esc, busy ? 'disabled' : '', Boolean(device));
    paintNicknames(state, nodeBase().origin);
  }
  // Leave both forms, the open wallet section and the scrolling containers mounted.
  function updateTask(message) {
    if (!saved?.isConnected) return render();
    for (const field of form?.elements || []) field.disabled = busy;
    if (!busy) updateSaved();
    else for (const button of saved.querySelectorAll('button')) button.disabled = true;
    report(message);
  }
  const task=async (work, pending='')=>{
    if(busy||!state.session)return;
    const token=state.session, identity=state.identity;
    const active=()=>state.session===token && state.sessionExpires*1000>Date.now();
    const verifyWallet = validateSessionWallet ? () => validateSessionWallet(token) : null;
    activityVersion++; busy=true;feedback='';updateTask(pending);
    try {
      if (verifyWallet && !(await verifyWallet())) {
        if (active() && saved) feedback='Could not check your wallet. Check the connection and try again.';
        return;
      }
      if (!active()) return;
      if (saved && state.walletOnly) {
        if (!device) throw Error('Unlock this browser before changing approvals.');
        await work(device, active);
        return;
      }
      const record=await loadIdentity(identity);
      if(!active()) return;
      if(!record?.keys?.signing?.privateKey)throw new Error(saved ?
        'Use the browser where you set up messaging to change approvals. This browser lacks the device key.' :
        'Session or local device keys unavailable');
      const api=new NulladitClient(nodeBase().origin,identity,record.keys,token,verifyWallet);
      await work(api,active);
    } catch(e){if(active())feedback=e.message||'Request failed';}
    finally{if(active()){busy=false;updateTask(feedback);}}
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
    if (button.getAttribute('aria-expanded') === 'true') {
      output.textContent = '';
      button.textContent = 'Show my public encryption key';
      button.setAttribute('aria-expanded', 'false');
      return;
    }
    button.disabled = true;
    output.textContent = 'Loading your public encryption key…';
    try {
      if (validateSessionWallet && !(await validateSessionWallet(token))) throw Error('Could not verify your wallet.');
      if (!active()) return;
      // An original device may still hold its retired key after a rotation elsewhere.
      // Only the authenticated account response can identify today's registered key.
      const response = await fetch(new URL('/contacts', nodeBase()), {
        method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error',
        referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_token: token }),
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw Error('The gateway could not load your registered public key. Try again.');
      const account = await response.json();
      if (account.identity !== identity) throw Error('The gateway returned a different account.');
      const encryptionKey = account.encryption_public;
      if (typeof encryptionKey !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(encryptionKey) ||
          btoa(atob(encryptionKey)) !== encryptionKey) {
        throw Error('Your registered public encryption key is unavailable from this browser and the gateway.');
      }
      if (!active()) return;
      if (validateSessionWallet && !(await validateSessionWallet(token))) throw Error('Could not verify your wallet.');
      if (!active()) return;
      output.textContent = encryptionKey;
      button.textContent = 'Hide my public encryption key';
      button.setAttribute('aria-expanded', 'true');
    } catch (error) {
      if (active()) output.textContent = error?.message || 'Could not read the public encryption key.';
    } finally {
      if (active()) button.disabled = false;
    }
  });
  const address = /^0x[0-9a-f]{40}$/i;
  const addressHint = 'A wallet address cannot approve a chat. Ask for their NULLADIT ID and public encryption key.';
  if (form) showPending(state, nodeBase().origin);
  form?.elements.identity.addEventListener('paste', event => {
    const details = event.clipboardData?.getData('text/plain').trim().match(/^([a-zA-Z0-9_-]{3,32})\s+([a-zA-Z0-9+/]{43}=)$/);
    if (!details) return;
    event.preventDefault();
    fillContact(form, details[1], details[2]);
  });
  form?.addEventListener('input', event => {
    if (event.target !== form.elements.verified) form.elements.verified.checked = false;
    const pastedWallet = [form.elements.identity, form.elements.key].some(el => address.test(el.value.trim()));
    status.textContent = pastedWallet ? addressHint : '';
  });
  form?.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !form.isConnected) return;
    const id = form.elements.identity.value.trim().toLowerCase().replaceAll(' ', '-');
    const key = form.elements.key.value.trim();
    if (address.test(id) || address.test(key)) return report(addressHint);
    if (!/^[a-z0-9_-]{3,32}$/.test(id) || id === state.identity) return report('Enter your contact’s permanent NULLADIT account ID.');
    if (!/^[A-Za-z0-9+/]{43}=$/.test(key) || btoa(atob(key)) !== key) return report('Paste their complete 44-character public encryption key.');
    if (!form.elements.verified.checked) return report('Verify their public encryption key independently, then check the box.');
    if (contacts.has(id) && contacts.get(id) !== key) return report('Withdraw approval before replacing a trusted key');
    if (state.walletOnly && !device) {
      const token = state.session;
      const scope = storageScope(state);
      busy = true;
      updateTask('Checking wallet…');
      try {
        const valid = await validateSessionWallet?.(token);
        if (!form.isConnected || token !== state.session || scope !== storageScope(state)) return;
        if (!valid) feedback = 'Check your wallet connection and try again.';
        else if (state.contactApprovals?.token === token &&
                 state.contactApprovals.contacts?.some(contact => contact.identity === id)) {
          feedback = 'Already approved. Check the contact list above.';
        } else {
          feedback = addPending(state, nodeBase().origin, id, key);
          if (!feedback) {
            form.reset();
            showPending(state, nodeBase().origin);
            const pendingDetails = document.querySelector('#pending-contacts')?.closest('details');
            if (pendingDetails) pendingDetails.open = true;
            feedback = root ? 'Saved locally. Unlock this browser, then review and approve the saved contact.' :
              'Saved on this browser. Approve on your registered browser, then refresh approvals here.';
          }
        }
      } catch {
        if (token === state.session) feedback = 'Could not save this contact. Check your wallet and browser storage.';
      } finally {
        if (token === state.session) {
          busy = false;
          if (form.isConnected) updateTask(feedback);
        }
      }
      return;
    }
    task(async (api, active) => {
      let result;
      try { result = await api.setContact(id, true, key); }
      catch (error) {
        if (error.status === 429) throw Error('Too many requests. Wait before trying again.');
        if (error.status >= 500 || !navigator.onLine || error.name === 'TimeoutError' || error.name === 'TypeError') {
          throw Error('Could not confirm approval. Refresh approvals before trying again.');
        }
        throw error;
      }
      if (!active()) return;
      if (result.accepted !== true) throw new Error('Approval not confirmed. Check approvals before trying again.');
      contacts.set(id,key);
      selected=id;
      archiveLoaded=false;
      try {
        persistContacts();
        form.reset();
        feedback='Approval accepted and saved on this device. Your contact must also approve you.';
      } catch {
        feedback='Approval accepted, but the key could not be saved. Check browser storage before leaving.';
      }
      void refreshApprovals?.({ afterMutation: true });
    }, 'Approving contact…');
  });
  const picker = saved || document.querySelector('.message-layout .contact-panel');
  picker?.addEventListener('click', event => {
    if (busy) return;
    const contact = event.target.closest('[data-contact]');
    if (contact) {
      selected = contact.dataset.contact;
      if (saved) updateSaved();
      else render();
      return;
    }
    if (!event.target.closest('#withdraw-contact')) return;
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
    if (active()) {
      contacts.delete(id);
      history = history.filter(m => m.peer !== id);
      selected = '';
      feedback = 'Approval withdrawn';
      try { forgetNickname(state, nodeBase().origin, id); }
      catch { feedback += '. Could not remove the local nickname.'; }
      if (state.contactApprovals?.contacts) {
        state.contactApprovals.contacts = state.contactApprovals.contacts.filter(c => c.identity !== id);
      }
      try { persistContacts(); }
      finally { void refreshApprovals?.({ afterMutation: true }); }
    }
  }, 'Withdrawing approval…');
  });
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
      if(active()){history=ordered([...history,{peer:id,mine:true,profile:result.messageProfile,text:message,sequence,order}]);feedback=sequence===null?'Gateway accepted ciphertext, but did not return a valid sequence':'Gateway accepted ciphertext';}
      try { await saveSent(api,id,message,sequence,scope,order,result.messageProfile); }
      catch { if(active()) feedback='Message accepted by node, but local history could not be saved. Do not resend automatically.'; }
    });
  });
  on('#refresh-inbox','click',()=>task(async(api,active)=>{ await synchronize(api,active); if(active())feedback='Inbox refreshed'; }));
}


