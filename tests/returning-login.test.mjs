import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const source = await readFile(new URL('../src/session-auth.js', import.meta.url),'utf8');
const A='0x'+'1'.repeat(40), B='0x'+'2'.repeat(40), nonce='a'.repeat(64), token='b'.repeat(64);
const keys={signing:{privateKey:{}},encryption:{privateKey:{}}};
async function fixture({onTimer,clock=Date.now,identities=['alice'], status=200, respondToRequest, missingKeys=false, challengeLifetime=120, expired=false, changeAfterSign=false, expireDuringSign=false, unauthorizedFirstSign=false, expireDuringPermissionRecovery=false, expireOnUnauthorized=false, changeOnUnauthorized=null, changeDuringMetaMaskPermissions=null, expireDuringMetaMaskPermissions=false, unauthorizedShape='top', isMetaMask=true, chainChangeAfterLogin=false, chainChangeAfterChallenge=false, nullSession=false, nullChallenge=false, changeAfterLogin=false, expiredSession=false, wrongSessionIdentity=false, initialChain='0x144',changeOnRejectedChallenge=null,changeDuringIdentityList=null,expireDuringLocalRead=false,arrayNonce=false,setupScenario=null,nameResponse=null,loginStatus=200,challengeResponse=null}={}) {
  let wallet=A, chain=initialChain, signs=0, authorizationRequests=0, permissionRequests=0, offset=0; const calls=[];
  class TestDate extends Date { static now(){ return clock()+offset; } }
  const expires=Math.floor(clock()/1000)+(expired?-1:challengeLifetime);
  const provider={isMetaMask,request:async({method,params})=>{
    if(method==='eth_chainId')return chain;
    if(method==='wallet_switchEthereumChain'){chain=params[0].chainId;return;}
    if(method==='eth_accounts')return [wallet];
    if(method==='wallet_requestPermissions'){permissionRequests++;if(changeDuringMetaMaskPermissions==='wallet')wallet=B;if(changeDuringMetaMaskPermissions==='chain')chain='0x1';if(expireDuringMetaMaskPermissions)offset=(challengeLifetime+1)*1000;return [{parentCapability:'eth_accounts'}];}
    if(method==='eth_requestAccounts'){authorizationRequests++;if(expireDuringPermissionRecovery)offset=(challengeLifetime+1)*1000;return [wallet];}
    if(method==='personal_sign'){signs++;if(unauthorizedFirstSign&&signs===1){if(changeOnUnauthorized==='wallet')wallet=B;if(changeOnUnauthorized==='chain')chain=initialChain==='0x1'?'0x144':'0x1';if(expireOnUnauthorized)offset=(challengeLifetime+1)*1000;if(unauthorizedShape==='nested')throw Object.assign(new Error('Internal JSON-RPC error.'),{code:-32603,data:{originalError:{code:4100,message:'The requested account and/or method has not been authorized by the user.'}}});if(unauthorizedShape==='message')throw new Error('The requested account and/or method has not been authorized by the user.');throw Object.assign(new Error('not authorized'),{code:4100});}if(changeAfterSign)wallet=B;if(expireDuringSign)offset=121000;return 'synthetic-signature';}
    throw Error(method);
  }};
  const fetch=async(url, options)=>{
    const path=url.pathname, body=JSON.parse(options.body);calls.push(path);
    const response=(data,status=200)=>({ok:status===200,status,json:async()=>data});
    const override = respondToRequest?.(path);
    if (override) return override;
    if(path==='/wallet/login/challenge'){
      if(challengeResponse){const override=challengeResponse();if(override)return override;}
      if(status!==200){
        if(changeOnRejectedChallenge==='wallet')wallet=B;
        if(changeOnRejectedChallenge==='chain')chain='0x1';
        return response({},status);
      }
      if((body.identity!==undefined && body.identity!=='alice')||body.wallet!==A)return response({},403);
      if(chainChangeAfterChallenge)chain='0x1';
      if(nullChallenge)return response(null);
      return response({nonce:arrayNonce?[nonce]:nonce,expires,message:['NULLADIT — Wallet Access Request','Action: Sign in to an existing NULLADIT messaging account','Purpose: Unlock this browser session so you can use NULLADIT messaging with this existing account.','What this approves: A temporary messaging login session for this account.','What this does not do: It does not send a blockchain transaction, transfer funds, approve tokens, create an account, or decrypt messages by itself.','Review: Approve only if you opened https://nulladit.org and started messaging sign-in.','Origin: https://nulladit.org','Account: '+(body.identity??'Existing account linked to this wallet'),'Wallet: '+A,'Network: ZKsync Era Mainnet (Chain ID: 324)','Nonce: '+nonce,'Expires (UTC): '+new Date(expires*1000).toISOString()].join('\n')});
    }
    if(path==='/wallet/login'){if(loginStatus!==200)return response({},loginStatus);if(nullSession)return response(null);if(changeAfterLogin)wallet=B;if(chainChangeAfterLogin)chain='0x1';return response({token,identity:wrongSessionIdentity?'bob':'alice',expires:expiredSession?Math.floor(Date.now()/1000)-1:expires});}
    if(path==='/wallet/logout')return response({revoked:true});
    if(path==='/setup/challenge'){
      if(!setupScenario)return response({},403);
      return response({nonce,expires,message:['NULLADIT — Wallet Access Request','Action: Start NULLADIT account setup','Purpose: Open a short-lived setup session so you can choose a messaging account name.','What this approves: Temporary authorization to continue account setup for this wallet.','What this does not do: This request alone does not create an account, lock a name, send a blockchain transaction, transfer funds, or approve tokens.','Review: Approve only if you opened https://nulladit.org and chose Create account.','Origin: https://nulladit.org','Wallet: '+A,'Network: ZKsync Era Mainnet (Chain ID: 324)','Nonce: '+nonce,'Expires (UTC): '+new Date(expires*1000).toISOString()].join('\n')});
    }
    if(path==='/setup/authenticate'){
      if(setupScenario==='expired')offset=121000;
      if(setupScenario==='wallet-change')wallet=B;
      if(setupScenario==='chain-change')chain='0x1';
      return response({token:setupScenario==='array-token'?[token]:token,wallet:setupScenario==='wrong-wallet'?B:A,expires,messaging_registrar:setupScenario==='bad-registrar'?{}:setupScenario==='missing-registrar'?undefined:A});
    }
    if(path==='/setup/logout')return response({revoked:true});
    if(path==='/setup/name')return response(nameResponse);
    throw Error('Unexpected request '+path);
  };
  const context=vm.createContext({setTimeout:(fn,ms)=>{ onTimer?.(ms);offset+=ms;fn(); },URL,fetch,AbortSignal,TextEncoder,Date:TestDate,console,window:{NULLADIT_CONFIG:{nodeUrl:'https://node.nulladit.org'},location:{origin:'https://nulladit.org'}}});
  const storage=new vm.SyntheticModule(['listIdentities','loadIdentity','getOrCreateIdentity'],function(){
    this.setExport('listIdentities',async()=>{if(changeDuringIdentityList==='wallet')wallet=B;if(changeDuringIdentityList==='chain')chain=initialChain==='0x1'?'0x144':'0x1';return identities;});
    this.setExport('loadIdentity',async()=>{if(expireDuringLocalRead)offset=(challengeLifetime+1)*1000;return missingKeys?null:{keys};});
    this.setExport('getOrCreateIdentity',async()=>{throw Error('Unexpected key write');});
  },{context});
  const crypto=new vm.SyntheticModule(['exportPublicKeys','generateIdentity','registrationDomain','signPayload'],function(){
    for(const key of ['exportPublicKeys','generateIdentity','signPayload'])this.setExport(key,()=>{throw Error('Unexpected key operation');});
    this.setExport('registrationDomain','test');
  },{context});
  const mod=new vm.SourceTextModule(source,{context,initializeImportMeta(meta){meta.env={};}});
  await mod.link(specifier=>specifier==='./key-storage.js'?storage:crypto);
  await mod.evaluate();
  return {accepted:mod.namespace.checkAcceptedRegistration,advance:ms=>offset+=ms,nameOffer:mod.namespace.generateNameOffer,lookup:mod.namespace.hasGatewayAccount,auth:mod.namespace.authenticateWallet,provider,calls,signs:()=>signs,authorizationRequests:()=>authorizationRequests,permissionRequests:()=>permissionRequests,setWallet:w=>wallet=w};
}
test('permanent acceptance requires the setup token, wallet, registrar and explicit response',async()=>{
  const data={messaging_registration:'era-permanent-v1',accepted:true,registrar:B,wallet:A};
  const f=await fixture({nameResponse:data});
  await assert.rejects(f.accepted('invalid',A,B),/Reconnect/);
  assert.deepEqual(f.calls,[]);
  assert.equal(await f.accepted(token,A,B),true);
  assert.deepEqual(f.calls,['/setup/name']);
  data.accepted=false;
  assert.equal(await f.accepted(token,A,B),false);
  for(const invalid of [{wallet:B},{registrar:A},{accepted:1},{messaging_registration:null}]){
    const bad=await fixture({nameResponse:{...data,...invalid}});
    await assert.rejects(bad.accepted(token,A,B),/Do not pay again/);
  }
  const down=await fixture({respondToRequest:()=>({ok:false,status:503,json:async()=>({error:'REGISTRATION_CHECK_UNAVAILABLE'})})});
  await assert.rejects(down.accepted(token,A,B),/Do not pay again/);
});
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

test('contact and messaging retries share the challenge cooldown', async () => {
  const f = await fixture({status: 429});
  await assert.rejects(f.auth(f.provider, A), /429/);
  await assert.rejects(f.lookup(A), /Try again in/);
  assert.deepEqual(f.calls, ['/wallet/login/challenge']);
  assert.equal(f.signs(), 0);
});

test('Phantom requests an address-only challenge even with a saved identity', async () => {
  const f = await fixture({ initialChain: '0x1', isMetaMask: false });
  const request = f.provider.request;
  f.provider.request = async call => {
    if (call.method === 'personal_sign') {
      assert.match(call.params[0], /^0x[0-9a-f]+$/);
      assert.match(Buffer.from(call.params[0].slice(2), 'hex').toString('utf8'),
        /Account: Existing account linked to this wallet/);
    }
    return request(call);
  };
  const result = await f.auth(f.provider, A, { phantom: true });
  assert.equal(result.identity, 'alice');
  assert.equal(result.walletOnly, false);
  assert.deepEqual(f.calls, ['/wallet/login/challenge', '/wallet/login']);
});


// An abandoned expiration callback must not end the newer authorization.
const expiryConsoleSource = await readFile(new URL('../src/console.js', import.meta.url),'utf8');
const expiryOwnershipSource = expiryConsoleSource.match(/function scheduleSessionExpiry\(expires\) \{[\s\S]*?\n\}/)?.[0];
assert.ok(expiryOwnershipSource);
for (const mode of ['cancelled','replaced','current','receipt']) {
  test('session expiry ownership on integration base: '+mode, () => {
    let seq=0, disconnects=0, renders=0;
    const callbacks=new Map();
    const state={setupToken:'synthetic', registrationReceipt:mode==='receipt'?{}:null,setupExpires:2000000000,nameOffer:{}};
    const sandbox={state,authGeneration:0,sessionExpiryTimer:null,registrationAttempt:null,
      renderConsole(){renders++},clearSession(){disconnects++},
      setTimeout(fn){callbacks.set(++seq,fn);return seq},clearTimeout(){}};
    vm.createContext(sandbox);
    vm.runInContext(expiryOwnershipSource+'\nscheduleSessionExpiry(2000000000)',sandbox);
    if(mode==='cancelled'){sandbox.sessionExpiryTimer=null;state.setupToken=null}
    if(mode==='replaced'){state.setupToken=null;vm.runInContext('scheduleSessionExpiry(2000000100)',sandbox)}
    callbacks.get(1)();
    assert.equal(disconnects,mode==='current'?1:0);
    if(mode==='replaced'){callbacks.get(2)();assert.equal(disconnects,1)}
    if(mode==='receipt'){assert.equal(renders,1);assert.equal(state.setupToken,null);assert.equal(state.registrationReceipt!==null,true)}
  });
}

// Rejected login is not permission to restore or register an account.
test('reconciliation: single saved identity rejected by gateway never triggers setup recovery',async()=>{
  const f=await fixture({status:403});
  await assert.rejects(f.auth(f.provider,A),/not matched/);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login/challenge']);
  assert.equal(f.signs(),0);
});
for(const createAccount of [false,true]) {
  for(const changeOnRejectedChallenge of ['wallet','chain']) {
    test('reconciliation: rejected challenge stops after '+changeOnRejectedChallenge+' change (create='+createAccount+')',async()=>{
      const f=await fixture({status:403,changeOnRejectedChallenge});
      await assert.rejects(f.auth(f.provider,A,{createAccount}),changeOnRejectedChallenge==='wallet'?/wallet changed/i:/Switch to ZKsync Era/);
      assert.deepEqual(f.calls,['/wallet/login/challenge']);
      assert.equal(f.signs(),0);
    });
  }
}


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
        renderConsole:()=>{}, validateSessionWallet:async()=>true,
        hasNetworkRegistration:async(_provider,wallet,block)=>{
          assert.equal(wallet,A);
          requests.push(block);
          return false;
        },
        authenticateWallet:async(_provider,_wallet,options)=>{
          requests.push(options.createAccount); throw error;
        }, savedRegistrationHash:()=>null, revokeSetupSession:async()=>{throw Error('Unexpected setup revocation');}};
      vm.createContext(sandbox);
      await vm.runInContext(connectSource+'\nconnectNodeSession(false)', sandbox);
      assert.deepEqual(requests,receiptStatus ? [false] : [false, 'latest']);
      assert.equal(state.resumePaidSetup,receiptStatus==='confirmed');
      assert.equal(state.showAccountSetup,false);
      assert.equal(state.needsRegistration,false);
      assert.match(state.walletError,/Messaging sign-in incomplete/);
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



for (const identities of [null, 'alice', {}, [null], [42], ['alice', {}], Array(1)]) {
  for (const mode of ['lookup', 'returning', 'create']) {
    test('malformed saved identities fail closed: '+JSON.stringify(identities)+' '+mode, async () => {
      const f=await fixture({identities});
      await assert.rejects(mode==='lookup'?f.lookup(A):f.auth(f.provider,A,{createAccount:mode==='create'}), /Local identity storage unavailable/);
      assert.deepEqual(f.calls,[]);
      assert.equal(f.signs(),0);
    });
  }
}

for (const status of [403,429]) {
  test('rejected returning login abandons obsolete setup timer: '+status, async () => {
    const setup='c'.repeat(64), cancelled=[], revocations=[];
    const state={wallet:A,walletProvider:{},session:null,authBusy:false,networkRegistered:true,
      registrationReceipt:null,setupToken:setup,setupExpires:2000000000,nameOffer:'synthetic',tab:'messages'};
    const sandbox={state,authGeneration:0,sessionExpiryTimer:17,awaitingRegistrationReceipt:()=>false,
      renderConsole:()=>{},authenticateWallet:async()=>{throw Object.assign(Error('Synthetic HTTP '+status),{status});},
      clearTimeout:id=>cancelled.push(id),revokeSetupSession:async value=>revocations.push(value)};
    vm.createContext(sandbox);
    await vm.runInContext(connectSource+'\nconnectNodeSession(false)',sandbox);
    assert.deepEqual(cancelled,[17]);
    assert.equal(sandbox.sessionExpiryTimer,null);
    assert.equal(state.setupExpires,null);
    assert.equal(state.setupToken,null);
    assert.equal(state.wallet,A);
    assert.deepEqual(revocations,[setup]);
    assert.match(state.walletError,/Messaging sign-in incomplete/);
  });
}
test('obsolete setup expiration cannot disconnect an in-flight returning login', async()=>{
  const state={wallet:A,walletProvider:{},session:null,authBusy:false,networkRegistered:true,
    registrationReceipt:null,setupToken:'c'.repeat(64),setupExpires:2000000000,nameOffer:'synthetic',tab:'messages'};
  let finish,disconnects=0,seq=0;
  const callbacks=new Map();
  const sandbox={state,authGeneration:0,sessionExpiryTimer:null,registrationAttempt:null,
    awaitingRegistrationReceipt:()=>false,renderConsole:()=>{},
    authenticateWallet:()=>new Promise(resolve=>{finish=resolve}),
    setTimeout:fn=>{callbacks.set(++seq,fn);return seq},clearTimeout:()=>{},
    clearSession:()=>{disconnects++;},revokeSetupSession:async()=>true,
    clearSavedRegistrationHash:()=>{},stopRegistrationReceiptWatch:()=>{},scheduleWalletContextCheck:()=>{}};
  vm.createContext(sandbox);
  vm.runInContext(expiryOwnershipSource+'\n'+connectSource+'\nscheduleSessionExpiry(2000000000)',sandbox);
  const pending=vm.runInContext('connectNodeSession(false)',sandbox);
  callbacks.get(1)();
  finish({needsRegistration:false,walletOnly:false,identity:'alice',token,expires:2000000100});
  await pending;
  assert.equal(disconnects,0);
  assert.equal(state.session,token);
  assert.equal(state.setupToken,null);
  callbacks.get(2)();
  assert.equal(disconnects,1);
});

for (const [phantom,initialChain] of [[false,'0x144'],[true,'0x1']]) {
  test('expired session during local identity read is revoked, phantom='+phantom, async () => {
    const f=await fixture({identities:phantom?['alice']:['bob','alice'],initialChain,isMetaMask:!phantom,expireDuringLocalRead:true});
    // Non-Phantom named login loads keys before signing; Phantom loads them after login.
    if (!phantom) {
      await assert.rejects(f.auth(f.provider,A),/expired/i);
      assert.equal(f.signs(),0);
    } else {
      await assert.rejects(f.auth(f.provider,A,{phantom}),/session expired/i);
      assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login','/wallet/logout']);
    }
  });
}

const actionSource = consoleSource.slice(consoleSource.indexOf('function messagingAction()'), consoleSource.indexOf('async function connectNodeSession('));
for (const [kind, registered, readError, resume, receipt, busy, expected] of [
  ['metamask', false, false, false, null, false, ['connect-node','create-messaging-account']],
  ['metamask', null, true, false, null, false, ['connect-node','resume-accepted','retry-registration']],
  ['metamask', true, false, true, {status:'confirmed'}, false, ['connect-node','create-messaging-account']],
  ['metamask', null, true, false, null, true, ['connect-node','resume-accepted','retry-registration']],
  ['phantom', false, false, true, null, false, ['connect-node']],
  ['phantom', null, true, false, null, false, ['connect-node','retry-registration']],
  ['metamask', true, false, false, null, false, ['connect-node']],
]) {
  test('messaging action retains explicit returning login: '+JSON.stringify([kind,registered,readError,resume,busy]), () => {
    const state={walletKind:kind,networkRegistered:registered,registrationReadError:readError,resumePaidSetup:resume,registrationReceipt:receipt,authBusy:busy,walletError:'Messaging sign-in incomplete: synthetic'};
    const html=vm.runInNewContext(actionSource+'\nmessagingAction()', {state,awaitingRegistrationReceipt:()=>false});
    assert.deepEqual([...html.matchAll(/id="([^"]+)"/g)].map(m=>m[1]),expected);
    if(busy) assert.equal([...html.matchAll(/<button[^>]* disabled/g)].length,expected.length);
    if(resume&&receipt) assert.match(html,/Finish account setup/);
  });
}
test('unconfirmed registration receipt prevents both actions',()=>{
  const html=vm.runInNewContext(actionSource+'\nmessagingAction()', {state:{},awaitingRegistrationReceipt:()=>true});
  assert.match(html,/disabled/);
  assert.doesNotMatch(html,/id="(?:connect-node|create-messaging-account)"/);
});

for (const busy of [false,true]) {
  test('Phantom explicit same-address continuation preserves returning login, busy='+busy,()=>{
    const state={walletKind:'phantom',phantomSetupAddress:A,networkRegistered:false,
      registrationReadError:false,resumePaidSetup:false,registrationReceipt:null,
      authBusy:busy,walletError:'Messaging sign-in incomplete: synthetic'};
    const html=vm.runInNewContext(actionSource+'\nmessagingAction()', {
      state,awaitingRegistrationReceipt:()=>false,registrationFeeNotice:'Synthetic fee notice'});
    assert.deepEqual([...html.matchAll(/id="([^"]+)"/g)].map(m=>m[1]),['start-phantom-setup','connect-node']);
    assert.match(html,/same Ethereum address/);
    assert.equal([...html.matchAll(/<button[^>]* disabled/g)].length,busy?2:0);
  });
}

for (const contextValid of [true,false]) {
  test('Phantom rejected returning sign-in revokes abandoned setup, context='+contextValid, async()=>{
    const setup='c'.repeat(64), revocations=[], cancelled=[];
    const state={wallet:A,walletProvider:{},walletKind:'phantom',session:null,authBusy:false,
      networkRegistered:true,registrationReceipt:null,setupToken:setup,setupExpires:2000000000,
      nameOffer:'synthetic',tab:'messages'};
    const sandbox={state,authGeneration:0,sessionExpiryTimer:17,awaitingRegistrationReceipt:()=>false,
      renderConsole:()=>{},authenticateWallet:async()=>{throw Object.assign(Error('Synthetic rejected login'),{status:403,walletOnlyLoginRejected:true});},
      validateSessionWallet:async()=>contextValid,clearTimeout:id=>cancelled.push(id),
      revokeSetupSession:async value=>{revocations.push(value);}};
    vm.createContext(sandbox);
    await vm.runInContext(connectSource+'\nconnectNodeSession(false)',sandbox);
    assert.deepEqual(revocations,[setup]);
    assert.deepEqual(cancelled,[17]);
    assert.equal(state.setupToken,null);
    assert.equal(state.session,null);
    assert.equal(state.showAccountSetup,false);
    assert.equal(state.phantomSetupAddress,contextValid?A:null);
  });
}

for (const identities of [['alice'], []]) {
  const mode = identities.length ? 'saved identity' : 'wallet-only';
  test(mode+': malformed challenge cannot initiate a signature or login', async () => {
    const f=await fixture({identities,arrayNonce:true});
    await assert.rejects(f.auth(f.provider,A), /Invalid login challenge/);
    assert.equal(f.signs(),0);
    assert.deepEqual(f.calls,['/wallet/login/challenge']);
  });
  test(mode+': malformed challenge cannot establish registration lookup', async () => {
    const f=await fixture({identities,arrayNonce:true});
    await assert.rejects(f.lookup(A), /Invalid login challenge/);
    assert.equal(f.signs(),0);
    assert.deepEqual(f.calls,['/wallet/login/challenge']);
  });
}
for (const invalid of [[token], null, 'invalid']) {
  test('invalid setup authorization blocks name request: '+JSON.stringify(invalid),async()=>{
    const f=await fixture();
    await assert.rejects(f.nameOffer(invalid), /Invalid setup token/);
    assert.deepEqual(f.calls,[]);
    assert.equal(f.signs(),0);
  });
}

for (const scenario of ['valid','expired','wallet-change','chain-change','array-token','wrong-wallet']) {
  test('explicit setup response validation: '+scenario,async()=>{
    const f=await fixture({identities:[],setupScenario:scenario});
    if(scenario==='valid'){
      const result=await f.auth(f.provider,A,{createAccount:true});
      assert.equal(result.needsRegistration,true);
      assert.equal(result.setupToken,token);
    }else{
      await assert.rejects(f.auth(f.provider,A,{createAccount:true}),/Invalid account-setup session|wallet changed|network changed|chain|expired|Switch to ZKsync Era Mainnet and retry/i);
    }
    assert.deepEqual(f.calls,['/setup/challenge','/setup/authenticate',...(['expired','wallet-change','chain-change','wrong-wallet'].includes(scenario)?['/setup/logout']:[])]);
    assert.equal(f.signs(),1);
  });
}
for(const scenario of ['valid','expired','array-token']){
  test('name offer response validation: '+scenario,async()=>{
    const f=await fixture({nameResponse:{offer_token:scenario==='array-token'?[token]:token,network_name:'Synthetic Name 1',expires_at:Math.floor(Date.now()/1000)+(scenario==='expired'?-1:120),locked:false}});
    if(scenario==='valid')assert.equal((await f.nameOffer(token)).offer_token,token);
    else if(scenario==='expired')await assert.rejects(f.nameOffer(token),{code:'NAME_OFFER_EXPIRED'});
    else await assert.rejects(f.nameOffer(token),/Invalid network-name offer/);
    assert.deepEqual(f.calls,['/setup/name']);
    assert.equal(f.signs(),0);
  });
}

test('malformed or locked offers cannot use the expired-offer retry path',async()=>{
  for(const invalid of [{expires_at:0},{expires_at:-1},{locked:true},{network_name:''},{offer_token:[token]}]){
    const f=await fixture({nameResponse:{offer_token:token,network_name:'Synthetic Name 1',expires_at:1,locked:false,...invalid}});
    await assert.rejects(f.nameOffer(token),e=>!e.code && /Invalid network-name offer/.test(e.message));
    assert.equal(f.signs(),0);
  }
});

for (const scenario of ['bad-registrar','missing-registrar']) {
  test('malformed setup registrar is rejected and authorization revoked: '+scenario,async()=>{
    const f=await fixture({identities:[],setupScenario:scenario});
    await assert.rejects(f.auth(f.provider,A,{createAccount:true}),/Invalid account-setup session/);
    assert.deepEqual(f.calls,['/setup/challenge','/setup/authenticate','/setup/logout']);
    assert.equal(f.signs(),1);
  });
}
for (const network_name of ['', 'Synthetic\nName', 'x'.repeat(33)]) {
  test('unusable name offer rejected before registration: '+JSON.stringify(network_name),async()=>{
    const f=await fixture({nameResponse:{offer_token:token,network_name,expires_at:Math.floor(Date.now()/1000)+120,locked:false}});
    await assert.rejects(f.nameOffer(token), /Invalid network-name offer/);
    assert.deepEqual(f.calls,['/setup/name']);
    assert.equal(f.signs(),0);
  });
}

for (const scenario of ['expired-before-name','expired-during-name','expired-offer','valid']) {
  test('console setup lifetime checked before showing name selection: '+scenario, async()=>{
    const setup='c'.repeat(64), revocations=[], requests=[], scheduled=[];
    const state={wallet:A,walletProvider:{},session:null,authBusy:false,networkRegistered:false,
      registrationReceipt:null,setupToken:null,setupExpires:null,tab:'messages'};
    let now=2000000000000;
    const expires=2000000120;
    const sandbox={state,authGeneration:0,sessionExpiryTimer:null,awaitingRegistrationReceipt:()=>false,
      renderConsole:()=>{},registrar:A,validateSessionWallet:async()=>true,
      Date:{now:()=>now},authenticateWallet:async()=>{
        if(scenario==='expired-before-name')now=expires*1000;
        return {needsRegistration:true,setupToken:setup,setupExpires:expires,messagingRegistrar:A};
      },generateNameOffer:async()=>{requests.push('/setup/name');
        if(scenario==='expired-during-name')now=expires*1000;
        return {network_name:'Synthetic Name 1',offer_token:token,
          expires_at:scenario==='expired-offer'?Math.floor(now/1000):expires+60};
      },revokeSetupSession:async value=>{revocations.push(value);},
      watchRegistrationReceipt:()=>{},savedRegistrationHash:()=>null,scheduleSessionExpiry:value=>scheduled.push(value)};
    vm.createContext(sandbox);
    await vm.runInContext(connectSource+'\nconnectNodeSession(true)',sandbox);
    assert.deepEqual(requests,scenario==='expired-before-name'?[]:['/setup/name']);
    if(scenario==='valid'){
      assert.equal(state.showAccountSetup,true);
      assert.equal(state.setupToken,setup);
      assert.deepEqual(scheduled,[expires]);
      assert.deepEqual(revocations,[]);
    }else if(scenario==='expired-offer'){
      assert.ok(!state.showAccountSetup && !state.nameOffer);
      assert.equal(state.setupToken,setup);
      assert.equal(state.setupExpires,expires);
      assert.deepEqual(scheduled,[expires]);
      assert.deepEqual(revocations,[]);
      assert.match(state.walletError,/offer expired/i);
    }else{
      assert.equal(state.showAccountSetup,false);
      assert.equal(state.setupToken,null);
      assert.equal(state.setupExpires,null);
      assert.equal(state.nameOffer,null);
      assert.deepEqual(scheduled,[]);
      assert.deepEqual(revocations,[setup]);
      assert.match(state.walletError,/expired/i);
    }
    assert.equal(state.session,null);
    assert.equal(state.authBusy,false);
  });
}

for (const [label,isMetaMask,phantom,initialChain] of [['MetaMask',true,false,'0x144'],['Coinbase',false,false,'0x144'],['Phantom',false,true,'0x1']]) {
  test(label+': expired challenge is not signed again after restoring wallet permissions',async()=>{
    const f=await fixture({unauthorizedFirstSign:true,expireDuringPermissionRecovery:true,isMetaMask,initialChain});
    await assert.rejects(f.auth(f.provider,A,{phantom}),/expired/i);
    assert.equal(f.signs(),1);
    assert.equal(f.authorizationRequests(),1);
    assert.deepEqual(f.calls,['/wallet/login/challenge']);
  });
}

for (const [mode,identities,phantom,createAccount,initialChain] of [['saved login',['alice'],false,false,'0x144'],['fresh login',[],false,false,'0x144'],['Phantom login',[],true,false,'0x1'],['explicit setup',[],false,true,'0x144']]) {
  for (const changeDuringIdentityList of ['wallet','chain']) {
    test(mode+': identity storage read cannot outlive '+changeDuringIdentityList+' context',async()=>{
      const f=await fixture({identities,phantom,initialChain,changeDuringIdentityList,setupScenario:'valid'});
      await assert.rejects(f.auth(f.provider,A,{phantom,createAccount}),changeDuringIdentityList==='wallet'?/wallet changed/i:/Mainnet/);
      assert.deepEqual(f.calls,[]);
      assert.equal(f.signs(),0);
    });
  }
}

// Permission restoration must not prompt for an already expired challenge.
for (const [name,phantom,isMetaMask,initialChain] of [['MetaMask',false,true,'0x144'],['Coinbase',false,false,'0x144'],['Phantom',true,false,'0x1']]) {
  test(name+' expired unauthorized challenge does not request permissions',async()=>{
    const f=await fixture({unauthorizedFirstSign:true,expireOnUnauthorized:true,isMetaMask,initialChain});
    await assert.rejects(f.auth(f.provider,A,{phantom}),/expired/i);
    assert.equal(f.signs(),1);assert.equal(f.authorizationRequests(),0);assert.equal(f.permissionRequests(),0);
    assert.deepEqual(f.calls,['/wallet/login/challenge']);
  });
}
test('MetaMask expiration during permissions prevents a second authorization prompt',async()=>{
  const f=await fixture({unauthorizedFirstSign:true,expireDuringMetaMaskPermissions:true});
  await assert.rejects(f.auth(f.provider,A),/expired/i);
  assert.equal(f.signs(),1);assert.equal(f.permissionRequests(),1);assert.equal(f.authorizationRequests(),0);
  assert.deepEqual(f.calls,['/wallet/login/challenge']);
});

// A rejected signature or permission prompt can coincide with a user wallet/network switch.
for (const [name,phantom,isMetaMask,initialChain] of [['MetaMask',false,true,'0x144'],['Coinbase',false,false,'0x144'],['Phantom',true,false,'0x1']]) {
  for (const changeOnUnauthorized of ['wallet','chain']) {
    test(name+' stale context after rejected signature blocks permission recovery: '+changeOnUnauthorized,async()=>{
      const f=await fixture({unauthorizedFirstSign:true,changeOnUnauthorized,isMetaMask,initialChain});
      await assert.rejects(f.auth(f.provider,A,{phantom}),changeOnUnauthorized==='wallet'?/wallet changed/i:/Mainnet/);
      assert.equal(f.signs(),1);
      assert.equal(f.permissionRequests(),0);
      assert.equal(f.authorizationRequests(),0);
      assert.deepEqual(f.calls,['/wallet/login/challenge']);
    });
  }
}
for (const changeDuringMetaMaskPermissions of ['wallet','chain']) {
  test('MetaMask stale context after permissions blocks account authorization: '+changeDuringMetaMaskPermissions,async()=>{
    const f=await fixture({unauthorizedFirstSign:true,changeDuringMetaMaskPermissions});
    await assert.rejects(f.auth(f.provider,A),changeDuringMetaMaskPermissions==='wallet'?/wallet changed/i:/Mainnet/);
    assert.equal(f.signs(),1);
    assert.equal(f.permissionRequests(),1);
    assert.equal(f.authorizationRequests(),0);
    assert.deepEqual(f.calls,['/wallet/login/challenge']);
  });
}

// A valid unsigned challenge must not be mistaken for proof of an existing binding.
// Exercise the real authentication function with synthetic gateway responses.
for (const [mode,identities,phantom,initialChain] of [['saved identity',['alice'],false,'0x144'],['fresh device',[],false,'0x144'],['Phantom',[],true,'0x1']]) {
  for (const loginStatus of [403,429,500]) {
    test(mode+': signed login rejection '+loginStatus+' never falls through to setup',async()=>{
      const f=await fixture({identities,initialChain,loginStatus,setupScenario:'valid'});
      await assert.rejects(f.auth(f.provider,A,{phantom}),err=>{
        assert.equal(err.status,loginStatus);
        assert.equal(err.walletOnlyLoginRejected===true,loginStatus===403&&mode!=='saved identity');
        return true;
      });
      assert.equal(f.signs(),1);
      assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login']);
    });
  }
}

// A rate-limited signed login must not solicit another signature during the cooldown.
test('signed login throttling prevents immediate retry challenge',async()=>{const f=await fixture({loginStatus:429});await assert.rejects(f.auth(f.provider,A),/429/);await assert.rejects(f.auth(f.provider,A),/429/);assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login']);assert.equal(f.signs(),1);});

// A late, shorter 429 must not shorten an existing gateway cooldown.
test('overlapping challenge throttles preserve the longest retry deadline',async()=>{
  const pending=[];
  let bothStarted;
  const started=new Promise(resolve=>{bothStarted=resolve;});
  const f=await fixture({identities:[],challengeResponse:()=>new Promise(resolve=>{
    pending.push(resolve);
    if(pending.length===2)bothStarted();
  })});
  const first=f.lookup(A).catch(error=>error);
  const second=f.lookup(A).catch(error=>error);
  await started;
  const throttled=seconds=>({ok:false,status:429,headers:{get:()=>String(seconds)}});
  pending[0](throttled(600));
  assert.match((await first).message,/429/);
  pending[1](throttled(1));
  assert.match((await second).message,/429/);
  const error=await f.lookup(A).catch(error=>error);
  assert.equal(error.status,429);
  assert.ok(Number(error.message.match(/in (\d+) seconds/)?.[1])>=590);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login/challenge']);
  assert.equal(f.signs(),0);
});

// A concurrent challenge throttle also applies to a signed login still awaiting approval.
test('in-flight wallet signature cannot submit login during a concurrent gateway cooldown',async()=>{
  let requests=0;
  const f=await fixture({challengeResponse:()=>++requests===1?null:{ok:false,status:429,headers:{get:()=> '60'}}});
  const request=f.provider.request;
  f.provider.request=async call=>{
    if(call.method==='personal_sign') await assert.rejects(f.lookup(A),/429/);
    return request(call);
  };
  await assert.rejects(f.auth(f.provider,A),/429/);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login/challenge']);
  assert.equal(f.signs(),1);
});

test('concurrent gateway cooldown before a returning-user signature prevents the prompt',async()=>{
  let requests=0, triggered=false;
  const f=await fixture({challengeResponse:()=>++requests===1?null:{ok:false,status:429,headers:{get:()=> '60'}}});
  const request=f.provider.request;
  f.provider.request=async call=>{
    if(call.method==='eth_accounts' && f.calls.length===1 && !triggered){
      triggered=true;
      await assert.rejects(f.lookup(A),/429/);
    }
    return request(call);
  };
  await assert.rejects(f.auth(f.provider,A),/429/);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login/challenge']);
  assert.equal(f.signs(),0);
});
test('concurrent gateway cooldown during rejected signature prevents permission recovery',async()=>{
  let requests=0;
  const f=await fixture({unauthorizedFirstSign:true,challengeResponse:()=>++requests===1?null:{ok:false,status:429,headers:{get:()=> '60'}}});
  const request=f.provider.request;
  f.provider.request=async call=>{
    if(call.method==='personal_sign' && f.signs()===0) await assert.rejects(f.lookup(A),/429/);
    return request(call);
  };
  await assert.rejects(f.auth(f.provider,A),/429/);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login/challenge']);
  assert.equal(f.signs(),1);
  assert.equal(f.permissionRequests(),0);
  assert.equal(f.authorizationRequests(),0);
});
for (const [code, outcome] of [[4001, 'cancelled'], [4200, 'unsupported'], [4900, 'disconnected']]) {
  test(`a ${outcome} signature creates no session and does not prompt again`, async () => {
    const f = await fixture();
    const request = f.provider.request;
    const rejection = Object.assign(new Error(outcome), { code });
    let prompts = 0;
    f.provider.request = async args => {
      if (args.method !== 'personal_sign') return request(args);
      prompts++;
      throw rejection;
    };
    await assert.rejects(f.auth(f.provider, A), { code });
    assert.equal(prompts, 1);
    assert.equal(f.permissionRequests(), 0);
    assert.equal(f.authorizationRequests(), 0);
    assert.deepEqual(f.calls, ['/wallet/login/challenge']);
  });
}
for (const addNetwork of [false, true]) {
  test(`declining to ${addNetwork ? 'add' : 'switch to'} Era stops sign-in before any signature`, async () => {
    const f = await fixture({ initialChain: '0x1' });
    const request = f.provider.request;
    const prompts = [];
    f.provider.request = async call => {
      if (!call.method.startsWith('wallet_')) return request(call);
      prompts.push(call.method);
      if (addNetwork && call.method === 'wallet_switchEthereumChain') {
        throw Object.assign(new Error('Unknown chain'), { code: 4902 });
      }
      throw Object.assign(new Error('Network request cancelled'), { code: 4001 });
    };
    await assert.rejects(f.auth(f.provider, A), { code: 4001 });
    assert.deepEqual(prompts, addNetwork
      ? ['wallet_switchEthereumChain', 'wallet_addEthereumChain']
      : ['wallet_switchEthereumChain']);
    assert.equal(f.signs(), 0);
    assert.deepEqual(f.calls, []);
  });
}
test('a refused login followed by a throttled contact check can recover after Retry-After', async () => {
  let rejectLogin = true;
  let throttleNextChallenge = false;
  const f = await fixture({
    identities: [],
    respondToRequest(path) {
      if (path === '/wallet/login' && rejectLogin) {
        rejectLogin = false;
        throttleNextChallenge = true;
        return {ok: false, status: 403, json: async () => ({})};
      }
      if (path === '/wallet/login/challenge' && throttleNextChallenge) {
        throttleNextChallenge = false;
        return {ok: false, status: 429, headers: new Headers({'Retry-After': '8'}), json: async () => ({})};
      }
    },
  });
  await assert.rejects(f.auth(f.provider, A), error => error.status === 403 && error.walletOnlyLoginRejected);
  await assert.rejects(f.lookup(A), error => error.status === 429);
  f.advance(6000);
  await assert.rejects(f.auth(f.provider, A), error => error.status === 429);
  assert.deepEqual(f.calls, ['/wallet/login/challenge', '/wallet/login', '/wallet/login/challenge']);
  assert.equal(f.signs(), 1);
  f.advance(2100);
  assert.equal((await f.auth(f.provider, A)).identity, 'alice');
  assert.equal(f.signs(), 2);
});

function setupFixtureResponse(expires, once, address=A) {
  const message = [
    'NULLADIT — Wallet Access Request',
    'Action: Start NULLADIT account setup',
    'Purpose: Open a short-lived setup session so you can choose a messaging account name.',
    'What this approves: Temporary authorization to continue account setup for this wallet.',
    'What this does not do: This request alone does not create an account, lock a name, send a blockchain transaction, transfer funds, or approve tokens.',
    'Review: Approve only if you opened https://nulladit.org and chose Create account.',
    'Origin: https://nulladit.org',
    'Wallet: '+address,
    'Network: ZKsync Era Mainnet (Chain ID: 324)',
    'Nonce: '+once,
    'Expires (UTC): '+new Date(expires*1000).toISOString()
  ].join('\n');
  return {ok:true,status:200,json:async()=>({nonce:once,expires,message})};
}

for(const [code,first] of [
  ['SETUP-EXPIRED', now=>setupFixtureResponse(now-1,nonce)],
  ['SETUP-CLOCK', now=>setupFixtureResponse(now+360,nonce)],
  ['SETUP-MISMATCH', now=>setupFixtureResponse(now+300,nonce,B)],
  ['SETUP-RESPONSE', now=>setupFixtureResponse(now+300,'invalid')],
  ['SETUP-RESPONSE', ()=>({ok:true,status:200,json:async()=>JSON.parse('{')})]
]){
  test('fresh setup on explicit retry after '+code,async()=>{
    let count=0;
    const f=await fixture({identities:[],setupScenario:'valid',respondToRequest(path){
      if(path!=='/setup/challenge')return;
      const now=Math.floor(Date.now()/1000);
      return ++count===1?first(now):setupFixtureResponse(now+300,'c'.repeat(64));
    }});
    await assert.rejects(f.auth(f.provider,A,{createAccount:true}),e=>{
      assert.equal(e.code,code);
      assert.ok(e.message.includes('['+code+']'));
      for(const secret of [A,B,nonce])assert.ok(!e.message.includes(secret));
      return true;
    });
    assert.equal(f.signs(),0);
    assert.deepEqual(f.calls,['/setup/challenge']);
    const result=await f.auth(f.provider,A,{createAccount:true});
    assert.equal(result.needsRegistration,true);
    assert.equal(f.signs(),1);
    assert.deepEqual(f.calls,['/setup/challenge','/setup/challenge','/setup/authenticate']);
  });
}
for(const cancel of [false,true]){
  test('setup with 16 seconds of clock skew checks the attempt again, cancel='+cancel,async()=>{
    let active=true, waited=0;
    const f=await fixture({identities:[],setupScenario:'valid',challengeLifetime:316,clock:()=>1800000000000,
      onTimer(ms){waited+=ms;if(cancel)active=false;}});
    const pending=f.auth(f.provider,A,{createAccount:true,setupCurrent:()=>active});
    if(cancel)await assert.rejects(pending,/cancelled/);
    else assert.equal((await pending).needsRegistration,true);
    assert.ok(waited>0&&waited<=1000);
    assert.equal(f.signs(),cancel?0:1);
  });
}
for(const paid of [false,true]){
  test('retry account setup stays available without restarting registration, paid='+paid,()=>{
    const state={networkRegistered:paid,resumePaidSetup:paid,walletKind:'metamask',
      registrationReceipt:paid?{status:'confirmed'}:null,walletError:'Account creation incomplete: [SETUP-EXPIRED] Request expired'};
    const html=vm.runInNewContext(actionSource+'\nmessagingAction()', {state,awaitingRegistrationReceipt:()=>false});
    assert.match(html,/id="create-messaging-account"\s*>Retry account setup/);
    assert.match(html,/id="connect-node"/);
  });
}

test('temporary registration check failure preserves sign-in and never starts another payment', async () => {
  const f = await fixture({identities: [], respondToRequest: path =>
    path === '/wallet/login' ? { ok: false, status: 503, json: async () => ({error: 'REGISTRATION_CHECK_UNAVAILABLE'}) } : null});
  await assert.rejects(f.auth(f.provider,A), e => e.status === 503 && /Do not pay again/.test(e.message) && !e.walletOnlyLoginRejected);
  assert.deepEqual(f.calls, ['/wallet/login/challenge', '/wallet/login']);
});

for (const registered of [true, false, null]) {
  test('name refusal leaves only sign-in, even after a failed registration read: ' + registered, () => {
    const state = {walletKind: 'metamask', networkRegistered: registered, registrationReadError: false,
      signInBeforeSetup: true, resumePaidSetup: true, walletError: 'Name request declined'};
    const render = () => vm.runInNewContext(actionSource + '\nmessagingAction()', {
      state, awaitingRegistrationReceipt: () => false,
    });
    const html = render();
    assert.deepEqual([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]), ['connect-node']);
    assert.doesNotMatch(html, /Register this wallet|Checking wallet registration/);
    state.signInBeforeSetup = false;
    assert.match(render(), /Finish account setup/);
  });
}

test('a receipt confirmed during wallet validation supersedes the pending resume button', async () => {
  const handlers = {};
  const state = { authBusy: false, registrationReceipt: { status: 'pending' } };
  const source = consoleSource.slice(consoleSource.indexOf('function bindRegistrationRecovery()'),
    consoleSource.indexOf('function bind()'));
  const sandbox = {state, authGeneration: 2,
    document: {querySelector: id => ({addEventListener: (_, fn) => {handlers[id] = fn;}})},
    validateSessionWallet: async () => {
      state.registrationReceipt.status = 'confirmed';
      state.signInBeforeSetup = true;
      return true;
    },
    stopRegistrationReceiptWatch: () => assert.fail('receipt was cleared'),
    connectNodeSession: () => assert.fail('unexpected prompt'),
  };
  vm.runInNewContext(source + '\nbindRegistrationRecovery()', sandbox);
  await handlers['#resume-accepted']();
  assert.equal(state.registrationReceipt.status, 'confirmed');
});
