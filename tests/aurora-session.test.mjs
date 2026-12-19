import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

test('packaged Aurora sessions require the selected gateway, live wallet and mutual contact', async t => {
  const dir = await mkdtemp(join(tmpdir(),'aurora-client-'));
  t.after(async () => { delete globalThis.document; await rm(dir,{recursive:true,force:true}); });
  await writeFile(join(dir,'package.json'),'{"type":"module"}');
  await writeFile(join(dir,'aurora-client.js'),await readFile(new URL('../src/aurora-client.js',import.meta.url)));
  await writeFile(join(dir,'session-auth.js'), `
    export const nodeBase = () => new URL("https://gateway.test");
    export const signOnEra = async () => "test signature";`);
  await writeFile(join(dir,'aurora-provider.js'),'export default {};');
  const {default:adapter} = await import(pathToFileURL(join(dir,'aurora-provider.js')));
  const api = await import(pathToFileURL(join(dir,'aurora-client.js')));
  const peer='alice', wallet='0x'+'a'.repeat(40);
  const state={session:'synthetic',sessionExpires:Date.now()/1000+300,tab:'messages',
    wallet,sessionWallet:wallet,identity:'bob',walletProvider:{request(){}},
    accountSnapshot:{token:'synthetic',selected:peer,contacts:[{identity:peer,mutual:true}]}};
  let calls=0, mounted;
  adapter.contacts=async () => ++calls;
  adapter.mount=(panel,binding,signal) => {mounted={binding,signal};};
  adapter.origin='https://elsewhere.test';
  await assert.rejects(api.auroraContacts(state,state.session));
  adapter.origin='https://gateway.test';
  adapter.verify=async()=>{throw Error('pin mismatch');};
  await assert.rejects(api.auroraContacts(state,state.session),/pin mismatch/);
  adapter.verify=async()=>{state.session=null;};
  await assert.rejects(api.auroraContacts(state,'synthetic'));
  assert.equal(calls,0);
  state.session='synthetic';
  adapter.verify=async()=>{};
  assert.deepEqual(await api.auroraContacts(state,state.session),{roster:1,profile:null});
  const host={dataset:{ordinaryContact:peer},replaceChildren(){}};
  globalThis.document={querySelector:()=>host,createElement:()=>({isConnected:true,remove(){}})};
  api.attachAurora(state,async()=>true);
  assert.equal(await mounted.binding.isActive(),true);
  await assert.rejects(mounted.binding.enroll('0x'+'b'.repeat(40),'fixture',0));
  const first=mounted;
  api.attachAurora(state,async()=>true);
  assert.equal(first,mounted);
  state.accountSnapshot.contacts[0].mutual=false;
  assert.equal(await first.binding.isActive(),false);
  api.attachAurora(state,async()=>true);
  assert.equal(first.signal.aborted,true);
  assert.equal(first,mounted);
  state.accountSnapshot.contacts[0].mutual=true;
  api.attachAurora(state,async()=>true);
  state.tab='contacts';
  assert.equal(await mounted.binding.isActive(),false);
  api.closeAurora();
  assert.equal(mounted.signal.aborted,true);
});

async function snapshotFixture(t) {
  const dir = await mkdtemp(join(tmpdir(),'aurora-logout-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  await writeFile(join(dir,'package.json'),'{"type":"module"}');
  for (const name of ['aurora-client.js','account-snapshot.js','message-badge.js','node-security.js']) {
    await writeFile(join(dir,name),await readFile(new URL('../src/'+name,import.meta.url)));
  }
  const adapter = {origin:'https://gateway.test',verify:async()=>{}};
  await writeFile(join(dir,'aurora-provider.js'),'export default {};');
  await writeFile(join(dir,'session-auth.js'),'export const nodeBase=()=>new URL("https://gateway.test"),signOnEra=null;');
  await writeFile(join(dir,'contact-nicknames.js'),'export const removeWithdrawnNicknames=null;');
  await writeFile(join(dir,'wallet-message.js'),'export const bindWalletComposer=null,walletComposer=null;');
  await writeFile(join(dir,'chat-history.js'),'export const chatHistoryTransfer=null;');
  const provider = (await import(pathToFileURL(join(dir,'aurora-provider.js')))).default;
  const api = await import(pathToFileURL(join(dir,'account-snapshot.js')));
  Object.assign(provider,adapter);
  const state = {session:'fixture',sessionWallet:'wallet',identity:'alice',sessionExpires:Date.now()/1000+60};
  const render = () => api.accountSnapshotView(state,String);
  return {provider,state,render,...api};
}

test('sign-out cancels Aurora roster reads and a late result cannot repopulate Messages', async t => {
  const {provider,state,loadAccountSnapshot,resetAccountReads} = await snapshotFixture(t);
  const started = Promise.withResolvers(), reply = Promise.withResolvers();
  provider.contacts = (token,signal) => {started.resolve(signal);return reply.promise;};
  const read = loadAccountSnapshot(state);
  assert.equal(loadAccountSnapshot(state),read);
  const signal = await started.promise;
  resetAccountReads(state);
  state.session = null;
  assert.equal(signal.aborted,true);
  reply.resolve({identity:'alice',contacts:[{identity:'bob',mutual:true}]});
  assert.equal(await read,false);
  assert.equal(state.accountSnapshot,null);
});

const verified = {
  release:'ab12cde'+'0'.repeat(33),receiptFingerprint:'f'.repeat(64),
  profile:{id:'nulladit-ordinary-mlkem768-x25519-signal-spqr-v1',
    handshake_classical:'X25519',handshake_post_quantum:'ML-KEM-768',
    continuous_classical:'X25519-Double-Ratchet',continuous_post_quantum:'SPQR-v1-ML-KEM-768',
    production_approved:true},
};
const roster = {identity:'alice',contacts:[{identity:'bob',mutual:true}]};

test('only the verified gateway result describes encryption before device authorization', async t => {
  const {provider,state,render,loadAccountSnapshot,resetAccountReads} = await snapshotFixture(t);
  provider.verify = async () => verified;
  provider.contacts = async () => ({...roster,profile:{id:'ignore-me'}});
  const pending = loadAccountSnapshot(state);
  assert.match(render(),/Checking the gateway/);
  await pending;
  const html = render();
  for (const phrase of ['Gateway profile verified at last refresh','ab12cde','X25519 + ML-KEM-768',
    'X25519 Double Ratchet','SPQR v1','WebAuthn PRF','HKDF-SHA-256','AES-256-GCM',
    'NULLADIT Device Authorization','Ed25519 public key','No payment or gas fee']) {
    assert.ok(html.includes(phrase) && html.indexOf(phrase)<html.indexOf('data-ordinary-contact'), phrase);
  }
  assert.doesNotMatch(html,/ignore-me|f{64}|Kyber1024|ab12cde0/);
  resetAccountReads(state);
  assert.doesNotMatch(render(),/Gateway profile verified|ML-KEM|data-ordinary-contact/);
});

test('incomplete, unrecognized and test profiles never claim verified production encryption', async t => {
  const {provider,state,render,loadAccountSnapshot} = await snapshotFixture(t);
  provider.contacts = async () => ({...roster,...verified});
  for (const config of [undefined,{}, {...verified,release:'<script>'}, {...verified,receiptFingerprint:''},
    ...Object.keys(verified.profile).map(key=>({...verified,profile:{...verified.profile,[key]:'wrong'}}))]) {
    provider.verify = async () => config;
    await loadAccountSnapshot(state);
    assert.match(render(),/Encryption profile unconfirmed/);
    assert.doesNotMatch(render(),/Gateway profile verified|ML-KEM|<script>/);
  }
  provider.verify = async () => ({...verified,profile:{...verified.profile,production_approved:false}});
  await loadAccountSnapshot(state);
  assert.match(render(),/Testing only/);
  assert.doesNotMatch(render(),/Gateway profile verified/);
});

test('failed refresh clears the profile and action, and a withdrawn selection cannot strand the next chat', async t => {
  const {provider,state,render,loadAccountSnapshot} = await snapshotFixture(t);
  provider.verify = async () => verified;
  provider.contacts = async () => ({identity:'alice',contacts:[...roster.contacts,{identity:'jane',mutual:true}]});
  await loadAccountSnapshot(state);
  state.accountSnapshot.selected='jane';
  provider.contacts = async () => roster;
  await loadAccountSnapshot(state);
  assert.equal(state.accountSnapshot.selected,undefined);
  assert.match(render(),/data-ordinary-contact="bob"/);
  provider.verify = async () => {throw Error('Unexpected gateway identity');};
  await loadAccountSnapshot(state);
  assert.match(render(),/Messaging unavailable/);
  assert.doesNotMatch(render(),/verified at last refresh|ML-KEM|data-ordinary-contact/);
});
