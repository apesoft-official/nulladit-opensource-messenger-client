import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

async function prepareClientFixture(dir) {
  await writeFile(join(dir,'package.json'),'{"type":"module"}');
  for (const file of ['rotation-factor.js', 'rotation-session.js', 'key-storage.js']) {
    await writeFile(join(dir, file), await readFile(new URL('../src/' + file, import.meta.url)));
  }
}

test('packaged Aurora sessions require the selected gateway, live wallet and mutual contact', async t => {
  const dir = await mkdtemp(join(tmpdir(),'aurora-client-'));
  t.after(async () => { delete globalThis.document; await rm(dir,{recursive:true,force:true}); });
  await prepareClientFixture(dir);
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
  assert.equal(await api.auroraContacts(state,state.session),1);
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

test('sign-out cancels Aurora roster reads and a late result cannot repopulate Messages', async t => {
  const dir = await mkdtemp(join(tmpdir(),'aurora-logout-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  await prepareClientFixture(dir);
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
  const {loadAccountSnapshot,resetAccountReads} = await import(pathToFileURL(join(dir,'account-snapshot.js')));
  const started = Promise.withResolvers(), reply = Promise.withResolvers();
  Object.assign(provider,adapter,{contacts(token,signal){started.resolve(signal);return reply.promise;}});
  const state = {session:'fixture',sessionWallet:'wallet',identity:'alice',sessionExpires:Date.now()/1000+60};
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
