import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const src = await readFile(new URL('../src/console.js', import.meta.url),'utf8');
const snippet = src.slice(src.indexOf('const accountReaders ='),src.indexOf('function discardExpiredName('));
const primary = '0x'+'a'.repeat(40);
const other = '0x'+'b'.repeat(40);

function fixture(reply, {batch=true, meta=true}={}) {
  const calls = [], listeners = new Map(), ended = [];
  const raw = {
    isMetaMask:meta, selectedAddress:primary, isConnected:()=>true,
    on(name, fn) { assert.equal(this,raw); assert.ok(!listeners.has(name)); listeners.set(name,fn); },
    async request(args) {
      assert.equal(this,raw);
      calls.push(args.method);
      return args.method==='eth_accounts' ? [primary] : '0x144';
    },
    _metamask:batch ? {
      async requestBatch(requests) {
        assert.equal(requests.length,1);
        const [{id,method,jsonrpc}] = requests;
        assert.equal(method,'eth_accounts');
        assert.equal(jsonrpc,'2.0');
        calls.push('batch');
        return reply({id,jsonrpc});
      }
    } : undefined
  };
  const state = {wallet:primary,walletKind:'metamask'};
  const sandbox = {raw,state,authGeneration:1,boundProviders:new WeakSet(),
    clearSession(reason){ended.push(reason); sandbox.authGeneration++; state.walletProvider=null;}};
  vm.runInNewContext(snippet+`
    state.walletProvider = metaMaskAccountReader(raw);
    bindProviderEvents(state.walletProvider);
    bindProviderEvents(metaMaskAccountReader(raw));`,sandbox);
  const reader = state.walletProvider;
  return {reader,raw,ended,calls,sandbox,emit:(name,arg)=>listeners.get(name)(arg),
    read:()=>reader.request({method:'eth_accounts'})};
}

for(const code of [-32000,-32002]){
  test('busy read '+code+' rejects without an empty account event or automatic retry',async()=>{
    let busy=true;
    const f=fixture(meta=>[busy ? {...meta,error:{code}} : {...meta,result:[primary,other]}]);
    await assert.rejects(f.read(),{code});
    assert.deepEqual(f.calls,['batch']);
    assert.deepEqual(f.ended,[]);
    busy=false;
    assert.deepEqual(await f.read(),[primary,other]);
    assert.equal(await f.reader.request({method:'eth_chainId'}),'0x144');
    assert.deepEqual(f.calls,['batch','batch','eth_chainId']);
  });
}
for(const [label,reply] of Object.entries({
  empty:m=>[{...m,result:[]}], switched:m=>[{...m,result:[other,primary]}],
  malformed:m=>[{...m,result:[primary,null]}], wrongId:m=>[{...m,id:m.id+1,result:[primary]}],
  mixed:m=>[{...m,error:{code:-32002},result:[primary]}],missing:()=>[],
  denied:m=>[{...m,error:{code:4100}}], disconnected:m=>[{...m,error:{code:4900}}],
  unavailable:()=>{throw Object.assign(Error('chain'),{code:4901});}
})){
  test('invalidates wallet on '+label,async()=>{
    const f=fixture(reply);
    await assert.rejects(f.read());
    assert.equal(f.ended.length,1);
  });
}
for(const [event,value] of [['accountsChanged',[]],['accountsChanged',[other,primary]],['chainChanged','0x1'],['disconnect',{}]]){
  test('real '+event+' '+JSON.stringify(value)+' supersedes a pending account check',async()=>{
    let resolve;
    const f=fixture(m=>new Promise(done=>{resolve=()=>done([{...m,result:[primary]}]);}));
    f.emit('accountsChanged',[primary,other]);
    assert.equal(f.ended.length,0);
    const pending=f.read();
    f.emit(event,value);
    assert.equal(f.ended.length,1);
    resolve();
    await assert.rejects(pending);
    assert.equal(f.ended.length,1);
  });
}
test('stale reply cannot end a new session and a changed selection stops the next read',async()=>{
  let resolve;
  const f=fixture(m=>new Promise(done=>{resolve=()=>done([{...m,result:[]}]);}));
  const pending=f.read();
  f.sandbox.authGeneration++;
  resolve();
  await assert.rejects(pending);
  assert.equal(f.ended.length,0);
  f.raw.selectedAddress=other;
  await assert.rejects(f.read());
  assert.equal(f.ended.length,1);
  assert.deepEqual(f.calls,['batch']);
});
test('ordinary providers keep their native request path',async()=>{
  for(const options of [{batch:false},{meta:false}]){
    const f=fixture(null,options);
    assert.equal(f.raw,f.reader);
    assert.deepEqual(await f.read(),[primary]);
    assert.deepEqual(f.calls,['eth_accounts']);
  }
});
