import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const source = await readFile(new URL('../src/session-auth.js', import.meta.url),'utf8');
const A='0x'+'1'.repeat(40), B='0x'+'2'.repeat(40), nonce='a'.repeat(64), token='b'.repeat(64);
const keys={signing:{privateKey:{}},encryption:{privateKey:{}}};
async function fixture({identities=['alice'], failList=false, status=200, malformedText=false, arrayNonce=false, rejectNamed=false, failLoad=false, expireLoad=false, loginStatusOnce=200, missingKeys=false, challengeLifetime=120, expired=false, changeAfterSign=false, expireDuringSign=false, unauthorizedFirstSign=false, expireDuringAuthorization=false, unauthorizedShape='top', isMetaMask=true, chainChangeAfterLogin=false, chainChangeAfterChallenge=false, nullSession=false, nullChallenge=false, changeAfterLogin=false, expiredSession=false, wrongSessionIdentity=false, invalidSessionToken=false, logoutFails=false, initialChain='0x144', changeOnRejectedChallenge=null, setupMode=null, nameMode='valid'}={}) {
  let wallet=A, chain=initialChain, signs=0, authorizationRequests=0, permissionRequests=0, offset=0; const calls=[];
  class TestDate extends Date { static now(){ return Date.now()+offset; } }
  const expires=Math.floor(Date.now()/1000)+(expired?-1:challengeLifetime);
  const provider={isMetaMask,request:async({method,params})=>{
    if(method==='eth_chainId')return chain;
    if(method==='wallet_switchEthereumChain'){chain=params[0].chainId;return;}
    if(method==='eth_accounts')return [wallet];
    if(method==='wallet_requestPermissions'){permissionRequests++;return [{parentCapability:'eth_accounts'}];}
    if(method==='eth_requestAccounts'){authorizationRequests++;if(expireDuringAuthorization)offset=121000;return [wallet];}
    if(method==='personal_sign'){signs++;if(unauthorizedFirstSign&&signs===1){if(unauthorizedShape==='nested')throw Object.assign(new Error('Internal JSON-RPC error.'),{code:-32603,data:{originalError:{code:4100,message:'The requested account and/or method has not been authorized by the user.'}}});if(unauthorizedShape==='message')throw new Error('The requested account and/or method has not been authorized by the user.');throw Object.assign(new Error('not authorized'),{code:4100});}if(changeAfterSign)wallet=B;if(expireDuringSign)offset=121000;return 'synthetic-signature';}
    throw Error(method);
  }};
  const fetch=async(url, options)=>{
    const path=url.pathname, body=JSON.parse(options.body);calls.push(path);
    const response=(data,status=200)=>({ok:status===200,status,json:async()=>data});
    if(path==='/wallet/login/challenge'){
      if(status!==200){if(changeOnRejectedChallenge==='wallet')wallet=B;if(changeOnRejectedChallenge==='chain')chain='0x1';return response({},status);}
      if(rejectNamed && body.identity!==undefined)return response({},403);
      if((body.identity!==undefined && body.identity!=='alice')||body.wallet!==A)return response({},403);
      if(chainChangeAfterChallenge)chain='0x1';
      if(nullChallenge)return response(null);
      return response({nonce:arrayNonce?[nonce]:nonce,expires,message:malformedText ? 'Synthetic noncanonical login request' : ['NULLADIT — Wallet Access Request','Action: Sign in to an existing NULLADIT messaging account','Purpose: Unlock this browser session so you can use NULLADIT messaging with this existing account.','What this approves: A temporary messaging login session for this account.','What this does not do: It does not send a blockchain transaction, transfer funds, approve tokens, create an account, or decrypt messages by itself.','Review: Approve only if you opened https://nulladit.org and started messaging sign-in.','Origin: https://nulladit.org','Account: '+(body.identity??'Existing account linked to this wallet'),'Wallet: '+A,'Network: ZKsync Era Mainnet (Chain ID: 324)','Nonce: '+nonce,'Expires (UTC): '+new Date(expires*1000).toISOString()].join('\n')});
    }
    if(path==='/wallet/login'){if(loginStatusOnce!==200){const rejected=loginStatusOnce;loginStatusOnce=200;return response({},rejected);}if(nullSession)return response(null);if(changeAfterLogin)wallet=B;if(chainChangeAfterLogin)chain='0x1';return response({token:invalidSessionToken?'invalid':token,identity:wrongSessionIdentity?'bob':'alice',expires:expiredSession?Math.floor(Date.now()/1000)-1:expires});}
    if(path==='/wallet/logout')return logoutFails?response({},503):response({revoked:true});
    if(path==='/setup/challenge'){
      if(!setupMode)return response({},403);
      return response({nonce:setupMode==='arrayNonce'?[nonce]:nonce,expires,message:['NULLADIT — Wallet Access Request','Action: Start NULLADIT account setup','Purpose: Open a short-lived setup session so you can choose a messaging account name.','What this approves: Temporary authorization to continue account setup for this wallet.','What this does not do: This request alone does not create an account, lock a name, send a blockchain transaction, transfer funds, or approve tokens.','Review: Approve only if you opened https://nulladit.org and chose Create account.','Origin: https://nulladit.org','Wallet: '+A,'Network: ZKsync Era Mainnet (Chain ID: 324)','Nonce: '+nonce,'Expires (UTC): '+new Date(expires*1000).toISOString()].join('\n')});
    }
    if(path==='/setup/authenticate' && setupMode){
      if(setupMode==='expired')offset=121000;
      if(setupMode==='walletChange')wallet=B;
      if(setupMode==='chainChange')chain='0x1';
      return response({token:setupMode==='arrayToken'?[token]:token,wallet:setupMode==='wrongWallet'?B:A,expires});
    }
    if(path==='/setup/name'){
      if(nameMode==='forbidden')return response({},403);
      return response({offer_token:nameMode==='arrayToken'?[token]:token,network_name:'Cedar Lake 1234',expires_at:Math.floor(Date.now()/1000)+(nameMode==='expired'?-1:120),locked:false});
    }
    if(path==='/setup/logout' && setupMode)return response({revoked:true});
    throw Error('Unexpected request '+path);
  };
  const context=vm.createContext({URL,fetch,AbortSignal,Date:TestDate,console,window:{NULLADIT_CONFIG:{nodeUrl:'https://node.nulladit.org'},location:{origin:'https://nulladit.org'}}});
  const storage=new vm.SyntheticModule(['listIdentities','loadIdentity','saveIdentity'],function(){
    this.setExport('listIdentities',async()=>{if(failList)throw Error('synthetic storage enumeration failure');return identities;});
    this.setExport('loadIdentity',async()=>{if(failLoad)throw Error('synthetic storage failure');if(expireLoad)offset=121000;return missingKeys?null:{keys};});
    this.setExport('saveIdentity',async()=>{throw Error('Unexpected key write');});
  },{context});
  const crypto=new vm.SyntheticModule(['exportPublicKeys','generateIdentity','registrationDomain','signPayload'],function(){
    for(const key of ['exportPublicKeys','generateIdentity','signPayload'])this.setExport(key,()=>{throw Error('Unexpected key operation');});
    this.setExport('registrationDomain','test');
  },{context});
  const mod=new vm.SourceTextModule(source,{context,initializeImportMeta(meta){meta.env={};}});
  await mod.link(specifier=>specifier==='./key-storage.js'?storage:crypto);
  await mod.evaluate();
  return {nameOffer:mod.namespace.generateNameOffer,lookup:mod.namespace.hasGatewayAccount,auth:mod.namespace.authenticateWallet,provider,calls,signs:()=>signs,authorizationRequests:()=>authorizationRequests,permissionRequests:()=>permissionRequests,setWallet:w=>wallet=w};
}
test('returning account and reload use login only',async()=>{for(let i=0;i<2;i++){const f=await fixture();const result=await f.auth(f.provider,A);assert.equal(result.identity,'alice');assert.equal(result.needsRegistration,false);assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login']);assert.equal(f.signs(),1);}});
test('empty phone signs in using only the connected wallet', async () => {
  const f = await fixture({identities: []});
  const session = await f.auth(f.provider, A);
  assert.equal(session.identity, 'alice');
  assert.equal(session.walletOnly, true);
  assert.equal(f.signs(), 1);
  assert.deepEqual(f.calls, ['/wallet/login/challenge','/wallet/login']);
});
test('fresh wallet lookup needs no separately entered account name', async () => {
  const f = await fixture({identities: []});
  const result = await f.auth(f.provider, A);
  assert.equal(result.walletOnly, true);
  assert.equal(result.identity, 'alice');
  assert.deepEqual(f.calls, ['/wallet/login/challenge','/wallet/login']);
  assert.equal(f.signs(), 1);
});
test('wallet lookup succeeds when saved identities belong to other accounts',async()=>{
  const f=await fixture({identities:['bob','carol']});
  assert.equal(await f.lookup(A),true);
  assert.equal(f.signs(),0);
  assert.equal((await f.auth(f.provider,A)).identity,'alice');
});
test('unmatched legacy lookup never starts setup or signs',async()=>{
  const f=await fixture({status:403,identities:[]});
  assert.equal(await f.lookup(A),false);
  assert.deepEqual(f.calls,['/wallet/login/challenge']);
  assert.equal(f.signs(),0);
});
test('registration detection ignores a generic wallet-only challenge',async()=>{
  const f=await fixture({identities:[]});
  assert.equal(await f.lookup(A,{includeWalletOnly:false}),false);
  assert.deepEqual(f.calls,[]);
  assert.equal(f.signs(),0);
});
test('wrong local identity is skipped, matching account selected',async()=>{const f=await fixture({identities:['bob','alice']});assert.equal((await f.auth(f.provider,A)).identity,'alice');assert.equal(f.signs(),1);});
test('rate limit and server error fail closed',async()=>{for(const status of [429,500,404]){const f=await fixture({status});await assert.rejects(f.auth(f.provider,A),new RegExp(String(status)));assert.deepEqual(f.calls,['/wallet/login/challenge']);assert.equal(f.signs(),0);}});
test('missing existing keys never requests signature or generates replacements',async()=>{const f=await fixture({missingKeys:true});await assert.rejects(f.auth(f.provider,A),/device keys unavailable/);assert.equal(f.signs(),0);});
test('expired challenge never signs',async()=>{const f=await fixture({expired:true});await assert.rejects(f.auth(f.provider,A),/Invalid login challenge/);assert.equal(f.signs(),0);});
test('wrong connected wallet fails before challenge',async()=>{const f=await fixture();f.setWallet(B);await assert.rejects(f.auth(f.provider,A),/wallet changed/i);assert.deepEqual(f.calls,[]);});
test('wallet switch during signature blocks login',async()=>{const f=await fixture({changeAfterSign:true});await assert.rejects(f.auth(f.provider,A),/wallet changed/i);assert.deepEqual(f.calls,['/wallet/login/challenge']);});
test('MetaMask authorization error refreshes account permission and retries once',async()=>{const f=await fixture({unauthorizedFirstSign:true});const result=await f.auth(f.provider,A);assert.equal(result.identity,'alice');assert.equal(f.signs(),2);assert.equal(f.permissionRequests(),1);assert.equal(f.authorizationRequests(),1);assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login']);});
test('Coinbase authorization recovery avoids unsupported permission method',async()=>{const f=await fixture({unauthorizedFirstSign:true,isMetaMask:false});const result=await f.auth(f.provider,A);assert.equal(result.identity,'alice');assert.equal(f.signs(),2);assert.equal(f.permissionRequests(),0);assert.equal(f.authorizationRequests(),1);});
test('nested MetaMask 4100 error refreshes permission',async()=>{const f=await fixture({unauthorizedFirstSign:true,unauthorizedShape:'nested'});assert.equal((await f.auth(f.provider,A)).identity,'alice');assert.equal(f.permissionRequests(),1);assert.equal(f.signs(),2);});
test('MetaMask authorization message without a code refreshes permission',async()=>{const f=await fixture({unauthorizedFirstSign:true,unauthorizedShape:'message'});assert.equal((await f.auth(f.provider,A)).identity,'alice');assert.equal(f.permissionRequests(),1);assert.equal(f.signs(),2);});
test('wallet switch during login revokes returned session',async()=>{const f=await fixture({changeAfterLogin:true});await assert.rejects(f.auth(f.provider,A),/wallet changed/i);assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login','/wallet/logout']);});
test('network switch to Era preserves existing login',async()=>{const f=await fixture({initialChain:'0x1'});assert.equal((await f.auth(f.provider,A)).identity,'alice');});
test('explicit creation cannot replace matched account',async()=>{const f=await fixture();await assert.rejects(f.auth(f.provider,A,{createAccount:true}),/already has/);assert.equal(f.signs(),0);});
test('only explicit creation reaches setup for missing identities',async()=>{const f=await fixture({identities:[]});await assert.rejects(f.auth(f.provider,A,{createAccount:true}),/setup\/challenge/);assert.deepEqual(f.calls,['/setup/challenge']);});
test('expired returned session is rejected without setup',async()=>{const f=await fixture({expiredSession:true});await assert.rejects(f.auth(f.provider,A),/Invalid session response/);assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login','/wallet/logout']);});
test('session for different account is rejected without setup',async()=>{const f=await fixture({wrongSessionIdentity:true});await assert.rejects(f.auth(f.provider,A),/Invalid session response/);assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login','/wallet/logout']);});

test('challenge expiring during wallet approval is never submitted',async()=>{const f=await fixture({expireDuringSign:true});await assert.rejects(f.auth(f.provider,A),/expired while awaiting wallet approval/);assert.equal(f.signs(),1);assert.deepEqual(f.calls,['/wallet/login/challenge']);});
test('network switch during login revokes the returned session',async()=>{const f=await fixture({chainChangeAfterLogin:true});await assert.rejects(f.auth(f.provider,A),/Switch to ZKsync Era/);assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login','/wallet/logout']);});

test('network change after challenge issuance is not silently switched back',async()=>{const f=await fixture({chainChangeAfterChallenge:true});await assert.rejects(f.auth(f.provider,A),/Switch to ZKsync Era/);assert.equal(f.signs(),0);assert.deepEqual(f.calls,['/wallet/login/challenge']);assert.equal(await f.provider.request({method:'eth_chainId'}),'0x1');});
test('null gateway session is rejected explicitly without setup or key writes',async()=>{const f=await fixture({nullSession:true});await assert.rejects(f.auth(f.provider,A),/Invalid session response/);assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login']);});

test('malformed successful existing identity challenge cannot initiate account setup',async()=>{const f=await fixture({nullChallenge:true});await assert.rejects(f.auth(f.provider,A,{createAccount:true}),/already has/);assert.deepEqual(f.calls,['/wallet/login/challenge']);assert.equal(f.signs(),0);});
test('null login challenge is rejected without signing or account setup',async()=>{const f=await fixture({nullChallenge:true});await assert.rejects(f.auth(f.provider,A),/Invalid login challenge/);assert.deepEqual(f.calls,['/wallet/login/challenge']);assert.equal(f.signs(),0);});

test('Coinbase unknown-chain response offers Era before requesting a login signature', async () => {
  const f = await fixture({initialChain: '0x1'});
  const request = f.provider.request;
  let added = false;
  f.provider.request = async call => {
    if (call.method === 'wallet_switchEthereumChain' && !added)
      throw Error('wallet_switchEthereumChain::chainId 0x144 not supported');
    if (call.method === 'wallet_addEthereumChain') {
      assert.equal(call.params[0].chainId, '0x144');
      assert.equal(f.signs(), 0);
      added = true;
      return null;
    }
    return request(call);
  };
  assert.equal((await f.auth(f.provider, A)).identity, 'alice');
  assert.equal(added, true);
});

test('fresh phone requests and signs the existing account challenge without device keys', async () => {
  const f = await fixture({identities: [], missingKeys: true});
  const result = await f.auth(f.provider, A);
  assert.equal(result.walletOnly, true);
  assert.equal(result.identity, 'alice');
  assert.equal(f.signs(), 1);
  assert.deepEqual(f.calls, ['/wallet/login/challenge', '/wallet/login']);
});

test('wallet lookup rejection never asks for an account name or signs', async () => {
  const f = await fixture({identities: [], status: 403});
  await assert.rejects(f.auth(f.provider, A), /not matched to a messaging account/);
  assert.equal(f.signs(), 0);
  assert.deepEqual(f.calls, ['/wallet/login/challenge']);
});

test('wallet sign-in opens chat when the authenticated identity has local keys', async () => {
  const f = await fixture();
  const result = await f.auth(f.provider, A);
  assert.equal(result.identity, 'alice');
  assert.equal(result.walletOnly, false);
});

test('accepts a five-minute login challenge when the device clock trails by two seconds', async () => {
  const f = await fixture({ identities: [], challengeLifetime: 302 });
  await f.auth(f.provider, A);
  assert.equal(f.signs(), 1);
});

test('rejects a challenge beyond the issuance clock tolerance before signing', async () => {
  const f = await fixture({ challengeLifetime: 330 });
  await assert.rejects(f.auth(f.provider, A), /Invalid login challenge/);
  assert.equal(f.signs(), 0);
});

// A rejected challenge is neither account absence proof nor recovery consent.
test('single saved identity rejected by gateway never triggers setup recovery',async()=>{
  const f=await fixture({status:403});
  await assert.rejects(f.auth(f.provider,A),/not matched/);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login/challenge']);
  assert.equal(f.signs(),0);
});
test('wallet-only lookup followed by storage failure revokes issued session',async()=>{
  const f=await fixture({rejectNamed:true,failLoad:true});
  await assert.rejects(f.auth(f.provider,A),/synthetic storage failure/);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login/challenge','/wallet/login','/wallet/logout']);
});
test('wallet-only lookup followed by expiry during key loading revokes issued session',async()=>{
  const f=await fixture({rejectNamed:true,expireLoad:true});
  await assert.rejects(f.auth(f.provider,A),/expired while finalizing/);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login/challenge','/wallet/login','/wallet/logout']);
});
for(const status of [403,429]) {
  test('post-signature rejection '+status+' never enters setup; explicit retry succeeds',async()=>{
    const f=await fixture({loginStatusOnce:status});
    await assert.rejects(f.auth(f.provider,A),new RegExp('/wallet/login \\('+status+'\\)'));
    assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login']);
    assert.equal((await f.auth(f.provider,A)).identity,'alice');
    assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login','/wallet/login/challenge','/wallet/login']);
  });
}

test('contact and messaging retries share the challenge cooldown', async () => {
  const f = await fixture({status: 429});
  await assert.rejects(f.auth(f.provider, A), /429/);
  await assert.rejects(f.lookup(A), /Try again in/);
  assert.deepEqual(f.calls, ['/wallet/login/challenge']);
  assert.equal(f.signs(), 0);
});

test('HTTP 200 with noncanonical login text does not sign or initiate setup', async () => {
  const f = await fixture({malformedText: true});
  await assert.rejects(f.auth(f.provider, A), /Invalid login challenge/);
  assert.deepEqual(f.calls, ['/wallet/login/challenge']);
  assert.equal(f.signs(), 0);
});


// A generic wallet-only challenge can be issued even when no account is bound.
// HTTP 200 at challenge time is not proof of registration or consent to setup.
for (const status of [403, 429]) {
  test('wallet-only signed login rejection ' + status + ' cannot initiate setup; retry preserves identity', async () => {
    const f = await fixture({identities: [], loginStatusOnce: status});
    await assert.rejects(f.auth(f.provider, A), error => {
      assert.equal(error.status, status);
      assert.equal(Boolean(error.walletOnlyLoginRejected), status === 403);
      return true;
    });
    assert.deepEqual(f.calls, ['/wallet/login/challenge', '/wallet/login']);
    assert.equal(f.signs(), 1);
    const session = await f.auth(f.provider, A);
    assert.equal(session.identity, 'alice');
    assert.equal(session.walletOnly, true);
    assert.equal(session.needsRegistration, false);
    assert.deepEqual(f.calls, ['/wallet/login/challenge', '/wallet/login', '/wallet/login/challenge', '/wallet/login']);
    assert.equal(f.signs(), 2);
  });
}

test('invalid session token is rejected without attempting to revoke an invalid token',async()=>{const f=await fixture({invalidSessionToken:true});await assert.rejects(f.auth(f.provider,A),/Invalid session response/);assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login']);});
test('failed cleanup preserves original rejection and never enters setup',async()=>{const f=await fixture({wrongSessionIdentity:true,logoutFails:true});await assert.rejects(f.auth(f.provider,A),/Invalid session response/);assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login','/wallet/logout']);});

// Storage failure is not evidence of an unregistered account.
for (const createAccount of [false,true]) {
  test('storage enumeration failure never initiates network authentication (create='+createAccount+')',async()=>{
    const f=await fixture({failList:true});
    await assert.rejects(f.auth(f.provider,A,{createAccount}),/synthetic storage enumeration failure/);
    assert.deepEqual(f.calls,[]);
    assert.equal(f.signs(),0);
  });
}
test('storage enumeration failure cannot be interpreted as negative registration lookup',async()=>{
  const f=await fixture({failList:true});
  await assert.rejects(f.lookup(A),/synthetic storage enumeration failure/);
  assert.deepEqual(f.calls,[]);
  assert.equal(f.signs(),0);
});

// Unexpected storage shape must fail closed rather than enumerate a string.
for (const includeWalletOnly of [false,true]) {
  for (const identities of ['alice', null, {length:0}]) {
    test('invalid identity storage shape is rejected (wallet-only='+includeWalletOnly+', shape='+String(identities)+')',async()=>{
      const f=await fixture({identities});
      await assert.rejects(f.lookup(A,{includeWalletOnly}),/Local identity storage unavailable/);
      assert.deepEqual(f.calls,[]);
      assert.equal(f.signs(),0);
    });
  }
}


// IndexedDB can return an array of keys whose members are not valid account names.
// Reject the entire malformed result before network lookup, signing or key writes.
for (const [label, identities] of [
  ['null entry', [null]], ['numeric entry', [123]],
  ['mixed invalid name', ['alice', 'bad name']],
  ['sparse list', Array(1)], ['object entry', [{}]]
]) {
  for (const includeWalletOnly of [false, true]) {
    test('malformed identity entry '+label+' blocks lookup (wallet-only='+includeWalletOnly+')', async()=>{
      const f=await fixture({identities});
      await assert.rejects(f.lookup(A,{includeWalletOnly}),/Local identity storage unavailable/);
      assert.deepEqual(f.calls,[]);
      assert.equal(f.signs(),0);
    });
  }
  for (const createAccount of [false, true]) {
    test('malformed identity entry '+label+' blocks authentication (create='+createAccount+')', async()=>{
      const f=await fixture({identities});
      await assert.rejects(f.auth(f.provider,A,{createAccount}),/Local identity storage unavailable/);
      assert.deepEqual(f.calls,[]);
      assert.equal(f.signs(),0);
    });
  }
}

// Reauthorization can take longer than a challenge's lifetime. Never prompt
// again to sign a challenge that expired during wallet authorization.
for (const isMetaMask of [true, false]) {
  test('expired challenge after authorization recovery never signs again (MetaMask='+isMetaMask+')', async () => {
    const f = await fixture({unauthorizedFirstSign:true, expireDuringAuthorization:true, isMetaMask});
    await assert.rejects(f.auth(f.provider,A), /expired/i);
    assert.equal(f.signs(),1);
    assert.equal(f.authorizationRequests(),1);
    assert.deepEqual(f.calls,['/wallet/login/challenge']);
  });
}

for (const identities of [['alice'], []]) {
  const mode = identities.length ? 'saved identity' : 'wallet-only';
  test(`${mode}: array nonce cannot initiate a signature or login`, async () => {
    const f = await fixture({ identities, arrayNonce: true });
    await assert.rejects(f.auth(f.provider, A), /Invalid login challenge/);
    assert.equal(f.signs(), 0);
    assert.deepEqual(f.calls, ['/wallet/login/challenge']);
  });
  test(`${mode}: array nonce cannot establish registration lookup`, async () => {
    const f = await fixture({ identities, arrayNonce: true });
    await assert.rejects(f.lookup(A), /Invalid login challenge/);
    assert.equal(f.signs(), 0);
    assert.deepEqual(f.calls, ['/wallet/login/challenge']);
  });
}

test('explicit new-account setup accepts a valid current session',async()=>{
  const f=await fixture({identities:[],setupMode:'valid'});
  const result=await f.auth(f.provider,A,{createAccount:true});
  assert.equal(result.needsRegistration,true);
  assert.equal(result.setupToken,token);
  assert.equal(f.signs(),1);
  assert.deepEqual(f.calls,['/setup/challenge','/setup/authenticate']);
});
for(const [setupMode,pattern,signs,logout] of [
  ['arrayNonce',/Invalid account-setup challenge/,0,false],
  ['arrayToken',/Invalid account-setup session/,1,false],
  ['expired',/Invalid account-setup session/,1,true],
  ['walletChange',/Connected wallet changed/,1,true],
  ['chainChange',/Switch to ZKsync Era/,1,true],
  ['wrongWallet',/Invalid account-setup session/,1,true],
]){
  test('explicit setup rejects '+setupMode+' without proceeding to name selection',async()=>{
    const f=await fixture({identities:[],setupMode});
    await assert.rejects(f.auth(f.provider,A,{createAccount:true}),pattern);
    assert.equal(f.signs(),signs);
    assert.deepEqual(f.calls,['/setup/challenge',...(signs?['/setup/authenticate']:[]),...(logout?['/setup/logout']:[])]);
  });
}

// A malformed or stale name offer must not advance setup or cause key writes.
for (const invalid of [[token], null, 'invalid']) {
  test('invalid setup token blocks name request: '+String(invalid),async()=>{
    const f=await fixture();
    await assert.rejects(f.nameOffer(invalid),/Invalid setup token/);
    assert.deepEqual(f.calls,[]);
    assert.equal(f.signs(),0);
  });
}
for (const nameMode of ['arrayToken','expired']) {
  test('invalid name offer rejected: '+nameMode,async()=>{
    const f=await fixture({nameMode});
    await assert.rejects(f.nameOffer(token),/Invalid network-name offer/);
    assert.deepEqual(f.calls,['/setup/name']);
    assert.equal(f.signs(),0);
  });
}
test('valid name offer remains usable',async()=>{
  const f=await fixture();
  const offer=await f.nameOffer(token);
  assert.equal(offer.offer_token,token);
  assert.equal(offer.network_name,'Cedar Lake 1234');
  assert.deepEqual(f.calls,['/setup/name']);
});
test('name endpoint policy rejection is not retried or followed by registration',async()=>{
  const f=await fixture({nameMode:'forbidden'});
  await assert.rejects(f.nameOffer(token),error=>error.status===403);
  assert.deepEqual(f.calls,['/setup/name']);
  assert.equal(f.signs(),0);
});

const consoleSource = await readFile(new URL('../src/console.js', import.meta.url), 'utf8');
const connectSource = consoleSource.slice(consoleSource.indexOf('async function connectNodeSession('), consoleSource.indexOf("window.addEventListener('offline'"));
for (const rejection of ['challenge', 'signed-login']) {
  for (const receiptStatus of [null, 'confirmed']) {
    test('returning console: '+rejection+' with receipt '+receiptStatus, async () => {
      const state = {wallet:A, walletProvider:{}, session:null, authBusy:false,
        networkRegistered:true, resumePaidSetup:false, registrationReceipt:receiptStatus ? {status:receiptStatus} : null,
        setupToken:null, tab:'messages'};
      const error = Object.assign(new Error('Synthetic HTTP 403'), rejection==='challenge'
        ? {code:'ACCOUNT_NOT_SET_UP'} : {walletOnlyLoginRejected:true});
      const requests=[];
      const sandbox = {state, authGeneration:0, awaitingRegistrationReceipt:()=>false,
        renderConsole:()=>{}, authenticateWallet:async(_provider,_wallet,options)=>{
          requests.push(options.createAccount); throw error;
        }, savedRegistrationHash:()=>null, revokeSetupSession:async()=>{throw Error('Unexpected setup revocation');}};
      vm.createContext(sandbox);
      await vm.runInContext(connectSource+'\nconnectNodeSession(false)', sandbox);
      assert.deepEqual(requests,[false]);
      assert.equal(state.resumePaidSetup,receiptStatus==='confirmed');
      assert.equal(state.showAccountSetup,false);
      assert.equal(state.needsRegistration,false);
      assert.match(state.walletError,/Messaging sign-in incomplete/);
    });
  }
}

// A rejected named challenge must not permit further requests after context changes.
for (const changeOnRejectedChallenge of ['wallet','chain']) {
  for (const createAccount of [false,true]) {
    test('rejected challenge stops after '+changeOnRejectedChallenge+' change (create='+createAccount+')',async()=>{
      const f=await fixture({identities:['alice','bob'],status:403,changeOnRejectedChallenge,setupMode:'valid'});
      await assert.rejects(f.auth(f.provider,A,{createAccount}),changeOnRejectedChallenge==='wallet'?/Connected wallet changed/:/Switch to ZKsync Era/);
      assert.deepEqual(f.calls,['/wallet/login/challenge']);
      assert.equal(f.signs(),0);
      if(changeOnRejectedChallenge==='chain')assert.equal(await f.provider.request({method:'eth_chainId'}),'0x1');
    });
  }
}

// A signed successful login is stronger evidence than a pre-login registration read.
for (const [networkRegistered, registrationReadError, resumePaidSetup] of [
  [false,false,false], [null,true,false], [true,false,true],
]) {
  test('successful returning login reconciles registration state '+JSON.stringify([networkRegistered,registrationReadError,resumePaidSetup]), async () => {
    const state={wallet:A,walletProvider:{},session:null,authBusy:false,
      networkRegistered,registrationReadError,resumePaidSetup,registrationReceipt:null,
      setupToken:null,tab:'messages'};
    const requests=[];
    const noop=()=>{};
    const sandbox={state,authGeneration:0,sessionExpiryTimer:null,awaitingRegistrationReceipt:()=>false,
      renderConsole:noop,authenticateWallet:async(_provider,_wallet,options)=>{
        requests.push(options.createAccount);
        return {needsRegistration:false,walletOnly:true,identity:'alice',token,expires:2000000000};
      },clearSavedRegistrationHash:noop,stopRegistrationReceiptWatch:noop,
      scheduleSessionExpiry:noop,scheduleWalletContextCheck:noop,loadAccountSnapshot:async()=>{}};
    vm.createContext(sandbox);
    await vm.runInContext(connectSource+'\nconnectNodeSession(false)',sandbox);
    assert.deepEqual(requests,[false]);
    assert.equal(state.session,token);
    assert.equal(state.identity,'alice');
    assert.equal(state.networkRegistered,true);
    assert.equal(state.registrationReadError,false);
    assert.equal(state.resumePaidSetup,false);
  });
}

 
// A completed login must not retain an earlier setup authorization or name screen.
for (const [existingSetup, revocationSucceeds] of [[true,true],[true,false],[false,true]]) {
  test('returning login clears superseded setup '+JSON.stringify([existingSetup,revocationSucceeds]), async () => {
    const setup = 'c'.repeat(64);
    const state = {wallet:A,walletProvider:{},session:null,authBusy:false,
      networkRegistered:true,registrationReadError:false,resumePaidSetup:existingSetup,
      registrationReceipt:null,setupToken:existingSetup?setup:null,
      setupExpires:existingSetup?2000000000:null,nameOffer:existingSetup?'synthetic-offer':null,
      needsRegistration:existingSetup,showAccountSetup:existingSetup,tab:'messages'};
    const revocations=[], requests=[];
    const noop=()=>{};
    const sandbox={state,authGeneration:0,sessionExpiryTimer:null,awaitingRegistrationReceipt:()=>false,
      renderConsole:noop,authenticateWallet:async(_provider,_wallet,options)=>{
        requests.push(options.createAccount);
        return {needsRegistration:false,walletOnly:false,identity:'alice',token,expires:2000000000};
      },clearSavedRegistrationHash:noop,stopRegistrationReceiptWatch:noop,
      scheduleSessionExpiry:noop,scheduleWalletContextCheck:noop,
      revokeSetupSession:async value=>{revocations.push(value);return revocationSucceeds;}};
    vm.createContext(sandbox);
    await vm.runInContext(connectSource+'\nconnectNodeSession(false)',sandbox);
    assert.deepEqual(requests,[false]);
    assert.equal(state.session,token);
    assert.equal(state.identity,'alice');
    assert.equal(state.setupToken,null);
    assert.equal(state.setupExpires,null);
    assert.equal(state.nameOffer,null);
    assert.equal(state.needsRegistration,false);
    assert.equal(state.showAccountSetup,false);
    assert.deepEqual(revocations,existingSetup?[setup]:[]);
  });
}


// An abandoned setup must not leave a timer that disconnects the wallet during retry.
const expirySource = consoleSource.slice(consoleSource.indexOf('function scheduleSessionExpiry('),
  consoleSource.indexOf('async function validateSessionWallet('));
for (const [hasTimer, status] of [[true,403],[true,429],[false,403]]) {
  test('failed returning login clears abandoned setup expiry '+JSON.stringify([hasTimer,status]), async () => {
    const setup = 'c'.repeat(64);
    const state = {wallet:A,walletProvider:{},session:null,authBusy:false,
      networkRegistered:true,registrationReceipt:null,setupToken:setup,
      setupExpires:2000000000,nameOffer:'synthetic',needsRegistration:true,showAccountSetup:true,tab:'messages'};
    const pending = new Map(), revocations = [];
    let seq = 0, disconnects = 0;
    const sandbox = {state,authGeneration:0,sessionExpiryTimer:null,registrationAttempt:null,
      awaitingRegistrationReceipt:()=>false,renderConsole:()=>{},
      authenticateWallet:async()=>{throw Object.assign(new Error('Synthetic rejection'),
        status===403?{walletOnlyLoginRejected:true}:{status});},
      revokeSetupSession:async value=>{revocations.push(value);return true;},
      setTimeout:fn=>{pending.set(++seq,fn);return seq;},
      clearTimeout:id=>pending.delete(id),clearSession:()=>{disconnects++;}};
    vm.createContext(sandbox);
    await vm.runInContext(expirySource+'\n'+connectSource+
      (hasTimer?'\nscheduleSessionExpiry(state.setupExpires);':'')+'\nconnectNodeSession(false)',sandbox);
    for(const cb of pending.values()) cb();
    assert.equal(disconnects,0);
    assert.equal(sandbox.sessionExpiryTimer,null);
    assert.equal(state.setupExpires,null);
    assert.equal(state.setupToken,null);
    assert.equal(state.nameOffer,null);
    assert.equal(state.wallet,A);
    assert.equal(state.showAccountSetup,false);
    assert.deepEqual(revocations,[setup]);
  });
}


// An earlier setup timer must not interrupt a returning login while the
// wallet signature/network response is pending. Active login expiry still applies.
for (const outcome of ['success', 403, 429]) {
  test('obsolete setup expiry during pending returning login: '+outcome, async () => {
    const setup='c'.repeat(64);
    const state={wallet:A,walletProvider:{},session:null,authBusy:false,
      setupToken:setup,setupExpires:2000000000,nameOffer:'synthetic-offer',
      registrationReceipt:null,tab:'messages'};
    const pending=new Map(), revoked=[];
    let seq=0, disconnects=0, finish, fail;
    const noop=()=>{};
    const sandbox={state,authGeneration:0,sessionExpiryTimer:null,registrationAttempt:null,
      awaitingRegistrationReceipt:()=>false,renderConsole:noop,
      clearSavedRegistrationHash:noop,stopRegistrationReceiptWatch:noop,scheduleWalletContextCheck:noop,
      revokeSession:async()=>{},revokeSetupSession:async value=>{revoked.push(value);},
      authenticateWallet:()=>new Promise((resolve,reject)=>{finish=resolve;fail=reject;}),
      setTimeout:fn=>{pending.set(++seq,fn);return seq;},
      clearTimeout:id=>pending.delete(id),clearSession:()=>{
        disconnects++;sandbox.authGeneration++;state.wallet=null;state.authBusy=false;
      }};
    vm.createContext(sandbox);
    const login=vm.runInContext(expirySource+'\n'+connectSource+
      '\nscheduleSessionExpiry(state.setupExpires);\nconnectNodeSession(false)',sandbox);
    // Advance through the old timer's deadline while the new login is pending.
    for(const [id,cb] of [...pending]) {pending.delete(id);cb();}
    if(outcome==='success')finish({token,identity:'alice',expires:2000000100});
    else fail(Object.assign(new Error('Synthetic rejection'),{status:outcome}));
    await login;
    assert.equal(disconnects,0);
    assert.equal(state.wallet,A);
    assert.equal(state.session,outcome==='success'?token:null);
    assert.equal(state.setupToken,null);
    assert.equal(state.setupExpires,null);
    assert.deepEqual(revoked,[setup]);
    if(outcome==='success') {
      assert.equal(pending.size,1);
      for(const cb of pending.values())cb();
      assert.equal(disconnects,1);
    } else assert.equal(pending.size,0);
  });
}


// Returning login must never accept a setup result, even if an auth adapter
// accidentally returns one. No name request or registration state may follow.
test('returning console refuses unexpected setup authorization', async () => {
  const setup='c'.repeat(64), requests=[], revocations=[];
  const state={wallet:A,walletProvider:{},session:null,authBusy:false,
    networkRegistered:true,registrationReceipt:null,setupToken:null,
    setupExpires:null,tab:'messages'};
  const sandbox={state,authGeneration:0,sessionExpiryTimer:null,
    awaitingRegistrationReceipt:()=>false,renderConsole:()=>{},
    registrar:A,validateSessionWallet:async()=>true,
    authenticateWallet:async()=>({needsRegistration:true,setupToken:setup,
      setupExpires:2000000000,messagingRegistrar:A}),
    revokeSetupSession:async value=>{revocations.push(value);},
    generateNameOffer:async()=>{requests.push('/setup/name');return {network_name:'Synthetic',offer_token:token};},
    watchRegistrationReceipt:()=>{},savedRegistrationHash:()=>null,scheduleSessionExpiry:()=>{}};
  vm.createContext(sandbox);
  await vm.runInContext(connectSource+'\nconnectNodeSession(false)',sandbox);
  assert.deepEqual(requests,[]);
  assert.deepEqual(revocations,[setup]);
  assert.equal(state.session,null);
  assert.equal(state.wallet,A);
  assert.equal(state.setupToken,null);
  assert.equal(state.showAccountSetup,false);
  assert.equal(state.needsRegistration,false);
  assert.match(state.walletError,/Messaging sign-in incomplete/);
});


// A callback belonging to a cancelled or replaced timer must never end
// the current session. Simulate a callback already handed to the event queue.
for (const mode of ['cancelled','replaced','current']) {
  test('session expiry callback ownership: '+mode, () => {
    let seq=0, disconnects=0;
    const callbacks=new Map();
    const state={setupToken:'synthetic',registrationReceipt:null};
    const sandbox={state,authGeneration:0,sessionExpiryTimer:null,registrationAttempt:null,
      renderConsole(){},clearSession(){disconnects++},
      setTimeout(fn){callbacks.set(++seq,fn);return seq;},clearTimeout(){}};
    vm.createContext(sandbox);
    vm.runInContext(expirySource+'\nscheduleSessionExpiry(2000000000)',sandbox);
    const stale=callbacks.get(1);
    if(mode==='cancelled'){sandbox.sessionExpiryTimer=null;state.setupToken=null;}
    if(mode==='replaced'){
      state.setupToken=null;
      vm.runInContext('scheduleSessionExpiry(2000000100)',sandbox);
    }
    stale();
    assert.equal(disconnects,mode==='current'?1:0);
    if(mode==='replaced'){
      callbacks.get(2)();
      assert.equal(disconnects,1);
    }
  });
}
