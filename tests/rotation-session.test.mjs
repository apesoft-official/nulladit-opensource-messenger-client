import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mountRotationSession} from '../src/rotation-session.js';

function fixture() {
  const calls={mount:0,validate:0,wallet:0,factor:0,rotated:0};
  const root={isConnected:true,children:[1],replaceChildren(...items){this.children=items;}};
  const walletProvider={request(){}};
  const state={session:'session',identity:'alice',walletProvider,sessionWallet:'0x'+'ab'.repeat(20),
    wallet:'0x'+'ab'.repeat(20),walletKind:'injected',sessionExpires:Math.floor(Date.now()/1000)+300,tab:'contacts'};
  const provider={origin:'https://gateway.example',mountRotation(panel,options,signal){calls.mount++;calls.options=options;calls.signal=signal;}};
  const stop=new AbortController();
  const input={root,state,provider,origin:provider.origin,stop,
    validate:async token=>{calls.validate++;return token==='session';},
    signWallet:async()=>{calls.wallet++;return 'wallet-signature';},
    signFactor:async()=>{calls.factor++;return 'factor-signature';},
    onRotated:()=>calls.rotated++};
  return {calls,root,state,provider,stop,input};
}

test('ordinary mounting never signs, enrolls, rotates or creates policy',()=>{
  const f=fixture();
  assert.equal(mountRotationSession(f.input),true);
  assert.equal(f.calls.mount,1);
  assert.deepEqual({wallet:f.calls.wallet,factor:f.calls.factor,rotated:f.calls.rotated},{wallet:0,factor:0,rotated:0});
  assert.deepEqual(Object.keys(f.calls.options).sort(),['enroll','identity','isActive','onRotated','onUncertain','session','signFactor','wallet']);
});

test('wallet and original-device proofs remain separate explicit callbacks',async()=>{
  const f=fixture();
  mountRotationSession(f.input);
  assert.equal(await f.calls.options.enroll(f.state.sessionWallet,'off-chain prompt',123),'wallet-signature');
  assert.equal(await f.calls.options.signFactor({authority:'device',payload:{account:'alice'},bytes:new Uint8Array([1])}),
    'factor-signature');
  assert.equal(f.calls.wallet,1);
  assert.equal(f.calls.factor,1);
  assert.ok(f.calls.validate>=4);
});

test('login, unsupported wallet and wrong gateway cannot mount or sign',()=>{
  for (const change of [
    f=>{f.state.tab='login';},f=>{f.state.walletKind='phantom';},
    f=>{f.input.origin='https://other.example';},f=>{f.state.session='';},
  ]) {
    const f=fixture();change(f);
    assert.equal(mountRotationSession(f.input),false);
    assert.deepEqual([f.calls.mount,f.calls.wallet,f.calls.factor],[0,0,0]);
  }
});

test('session change or cancellation blocks late proofs and completion',async()=>{
  const f=fixture();
  mountRotationSession(f.input);
  f.state.session='replacement';
  await assert.rejects(f.calls.options.enroll(f.state.sessionWallet,'prompt',123),/changed/);
  await assert.rejects(f.calls.options.signFactor({authority:'device',payload:{account:'alice'},bytes:new Uint8Array([1])}),/changed/);
  f.calls.options.onRotated({account:'alice'});
  assert.deepEqual([f.calls.wallet,f.calls.factor,f.calls.rotated],[0,0,0]);
  f.stop.abort();
  assert.equal(await f.calls.options.isActive(),false);
});

test('provider failure clears and aborts only the rotation panel',()=>{
  const f=fixture();
  f.provider.mountRotation=()=>{throw Error('provider failure');};
  assert.equal(mountRotationSession(f.input),false);
  assert.equal(f.stop.signal.aborted,true);
  assert.deepEqual(f.root.children,[]);
});

for (const kind of ['wallet','factor']) {
  const start=(f,signal)=>kind==='wallet'
    ? f.calls.options.enroll(f.state.sessionWallet,'off-chain prompt',123,signal)
    : f.calls.options.signFactor({signal});
  test('cancel during validation prevents a late '+kind+' prompt',async()=>{
    const f=fixture(), attempt=new AbortController();
    const gate=Promise.withResolvers();
    f.input.validate=()=>gate.promise;
    mountRotationSession(f.input);
    const work=start(f,attempt.signal);
    attempt.abort();
    gate.resolve(true);
    await assert.rejects(work);
    assert.equal(f.calls[kind],0);
    assert.equal(await f.calls.options.isActive(),true);
    await start(f,new AbortController().signal);
    assert.equal(f.calls[kind],1);
  });
  test('cancel in the '+kind+' prompt reaches the signer and discards its reply',async()=>{
    for (const endSession of [false,true]) {
      const f=fixture(), attempt=new AbortController();
      const entered=Promise.withResolvers(), gate=Promise.withResolvers();
      f.input[kind==='wallet'?'signWallet':'signFactor']=({signal})=>{
        entered.resolve(signal);
        return gate.promise;
      };
      mountRotationSession(f.input);
      const work=start(f,attempt.signal);
      const signal=await entered.promise;
      (endSession?f.stop:attempt).abort();
      gate.resolve('late signature');
      await assert.rejects(work);
      assert.equal(signal.aborted,true);
      assert.equal(await f.calls.options.isActive(),!endSession);
    }
  });
}

test('an uncertain confirmation can end only its own local session and only once',()=>{
  for (const change of ['none','left contacts','new login','wallet','identity','provider']) {
    const f=fixture();
    let ended=0;
    f.input.onUncertain=()=>ended++;
    mountRotationSession(f.input);
    if (change==='left contacts') {
      f.state.tab='messages';
      f.root.isConnected=false;
      f.stop.abort();
    }
    if (change==='new login') f.state.session='new token';
    if (change==='wallet') f.state.wallet='0x'+'cd'.repeat(20);
    if (change==='identity') f.state.identity='bob';
    if (change==='provider') f.state.walletProvider={request(){}};
    f.calls.options.onUncertain();
    f.calls.options.onUncertain();
    f.calls.options.onRotated({account:'alice'});
    assert.equal(ended,['none','left contacts'].includes(change)?1:0,change);
    assert.equal(f.calls.rotated,0,change);
    assert.deepEqual([f.calls.wallet,f.calls.factor,f.calls.validate],[0,0,0]);
  }
});

test('completed rotation cannot be replaced by late uncertainty',()=>{
  const f=fixture();
  let ended=0;
  f.input.onUncertain=()=>ended++;
  mountRotationSession(f.input);
  f.calls.options.onRotated({account:'alice'});
  f.calls.options.onUncertain();
  f.calls.options.onRotated({account:'alice'});
  assert.deepEqual([ended,f.calls.rotated],[0,1]);
});
