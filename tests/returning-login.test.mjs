import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const source = await readFile(new URL('../src/session-auth.js', import.meta.url),'utf8');
const A='0x'+'1'.repeat(40), B='0x'+'2'.repeat(40), nonce='a'.repeat(64), token='b'.repeat(64);
const keys={signing:{privateKey:{}},encryption:{privateKey:{}}};
async function fixture({identities=['alice'], status=200, missingKeys=false, partialKeys=false, storageFailure=false, expireDuringKeyRead=false, walletChangeDuringKeyRead=false, expireDuringFinalContext=false, expired=false, changeAfterSign=false, expireDuringSign=false, chainChangeAfterLogin=false, chainChangeAfterChallenge=false, nullSession=false, nullChallenge=false, changeAfterLogin=false, expiredSession=false, wrongSessionIdentity=false, initialChain='0x144'}={}) {
  let wallet=A, chain=initialChain, signs=0, offset=0; const calls=[], keyReads=[];
  class TestDate extends Date { static now(){ return Date.now()+offset; } }
  const expires=Math.floor(Date.now()/1000)+(expired?-1:120);
  const provider={request:async({method,params})=>{
    if(method==='eth_chainId')return chain;
    if(method==='wallet_switchEthereumChain'){chain=params[0].chainId;return;}
    if(method==='eth_accounts'){if(expireDuringFinalContext && calls.includes('/wallet/login'))offset=121000;return [wallet];}
    if(method==='personal_sign'){signs++;if(changeAfterSign)wallet=B;if(expireDuringSign)offset=121000;return 'synthetic-signature';}
    throw Error(method);
  }};
  const fetch=async(url, options)=>{
    const path=url.pathname, body=JSON.parse(options.body);calls.push(path);
    const response=(data,status=200)=>({ok:status===200,status,json:async()=>data});
    if(path==='/wallet/login/challenge'){
      if(status!==200)return response({},status);
      if((body.identity!==undefined && body.identity!=='alice')||body.wallet!==A)return response({},403);
      if(chainChangeAfterChallenge)chain='0x1';
      if(nullChallenge)return response(null);
      return response({nonce,expires,message:['NULLADIT — Wallet Access Request','Action: Sign in to an existing NULLADIT messaging account','Purpose: Unlock this browser session so you can use NULLADIT messaging with this existing account.','What this approves: A temporary messaging login session for this account.','What this does not do: It does not send a blockchain transaction, transfer funds, approve tokens, create an account, or decrypt messages by itself.','Review: Approve only if you opened https://nulladit.org and started messaging sign-in.','Origin: https://nulladit.org','Account: '+(body.identity??'Existing account linked to this wallet'),'Wallet: '+A,'Network: ZKsync Era Mainnet (Chain ID: 324)','Nonce: '+nonce,'Expires (UTC): '+new Date(expires*1000).toISOString()].join('\n')});
    }
    if(path==='/wallet/login'){if(nullSession)return response(null);if(changeAfterLogin)wallet=B;if(chainChangeAfterLogin)chain='0x1';return response({token,identity:wrongSessionIdentity?'bob':'alice',expires:expiredSession?Math.floor(Date.now()/1000)-1:expires});}
    if(path==='/wallet/logout')return response({revoked:true});
    if(path==='/setup/challenge')return response({},403);
    throw Error('Unexpected request '+path);
  };
  const context=vm.createContext({URL,fetch,AbortSignal,Date:TestDate,console,window:{NULLADIT_CONFIG:{nodeUrl:'https://node.nulladit.org'},location:{origin:'https://nulladit.org'}}});
  const storage=new vm.SyntheticModule(['listIdentities','loadIdentity','saveIdentity'],function(){
    this.setExport('listIdentities',async()=>identities);
    this.setExport('loadIdentity',async identity=>{
      keyReads.push(identity);
      if(expireDuringKeyRead) offset=121000;
      if(walletChangeDuringKeyRead) wallet=B;
      if(storageFailure) throw Error('Synthetic identity storage failure');
      if(missingKeys||!identities.includes(identity)) return null;
      return {keys:partialKeys?{signing:keys.signing}:keys};
    });
    this.setExport('saveIdentity',async()=>{throw Error('Unexpected key write');});
  },{context});
  const crypto=new vm.SyntheticModule(['exportPublicKeys','generateIdentity','registrationDomain','signPayload'],function(){
    for(const key of ['exportPublicKeys','generateIdentity','signPayload'])this.setExport(key,()=>{throw Error('Unexpected key operation');});
    this.setExport('registrationDomain','test');
  },{context});
  const mod=new vm.SourceTextModule(source,{context,initializeImportMeta(meta){meta.env={};}});
  await mod.link(specifier=>specifier==='./key-storage.js'?storage:crypto);
  await mod.evaluate();
  return {auth:mod.namespace.authenticateWallet,provider,calls,keyReads,signs:()=>signs,setWallet:w=>wallet=w};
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
test('pasted address must match the selected wallet before a challenge', async () => {
  const f = await fixture({identities: []});
  await assert.rejects(f.auth(f.provider, A, {accountName:B}), /same wallet address/);
  assert.deepEqual(f.calls, []);
});
test('all 403 mismatches never enter setup',async()=>{const f=await fixture({identities:['bob','carol']});await assert.rejects(f.auth(f.provider,A),/gateway rejected the saved messaging identities/);assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login/challenge']);assert.equal(f.signs(),0);});
test('wrong local identity is skipped, matching account selected',async()=>{const f=await fixture({identities:['bob','alice']});assert.equal((await f.auth(f.provider,A)).identity,'alice');assert.equal(f.signs(),1);});
test('rate limit and server error fail closed',async()=>{for(const status of [429,500,404]){const f=await fixture({status});await assert.rejects(f.auth(f.provider,A),new RegExp(String(status)));assert.deepEqual(f.calls,['/wallet/login/challenge']);assert.equal(f.signs(),0);}});
test('missing existing keys never requests signature or generates replacements',async()=>{const f=await fixture({missingKeys:true});await assert.rejects(f.auth(f.provider,A),/device keys unavailable/);assert.equal(f.signs(),0);});
test('expired challenge never signs',async()=>{const f=await fixture({expired:true});await assert.rejects(f.auth(f.provider,A),/Invalid login challenge/);assert.equal(f.signs(),0);});
test('wrong connected wallet fails before challenge',async()=>{const f=await fixture();f.setWallet(B);await assert.rejects(f.auth(f.provider,A),/wallet changed/i);assert.deepEqual(f.calls,[]);});
test('wallet switch during signature blocks login',async()=>{const f=await fixture({changeAfterSign:true});await assert.rejects(f.auth(f.provider,A),/wallet changed/i);assert.deepEqual(f.calls,['/wallet/login/challenge']);});
test('wallet switch during login revokes returned session',async()=>{const f=await fixture({changeAfterLogin:true});await assert.rejects(f.auth(f.provider,A),/wallet changed/i);assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login','/wallet/logout']);});
test('network switch to Era preserves existing login',async()=>{const f=await fixture({initialChain:'0x1'});assert.equal((await f.auth(f.provider,A)).identity,'alice');});
test('explicit creation cannot replace matched account',async()=>{const f=await fixture();await assert.rejects(f.auth(f.provider,A,{createAccount:true}),/already has/);assert.equal(f.signs(),0);});
test('only explicit creation reaches setup for missing identities',async()=>{const f=await fixture({identities:[]});await assert.rejects(f.auth(f.provider,A,{createAccount:true}),/setup\/challenge/);assert.deepEqual(f.calls,['/setup/challenge']);});
test('expired returned session is rejected without setup',async()=>{const f=await fixture({expiredSession:true});await assert.rejects(f.auth(f.provider,A),/Invalid session response/);assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login']);});
test('session for different account is rejected without setup',async()=>{const f=await fixture({wrongSessionIdentity:true});await assert.rejects(f.auth(f.provider,A),/Invalid session response/);assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login']);});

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
  const result = await f.auth(f.provider, A, {accountName: ' Alice '});
  assert.equal(result.walletOnly, true);
  assert.equal(result.identity, 'alice');
  assert.equal(f.signs(), 1);
  assert.deepEqual(f.calls, ['/wallet/login/challenge', '/wallet/login']);
});

test('wrong account on a fresh phone never prompts or starts registration', async () => {
  const f = await fixture({identities: []});
  await assert.rejects(f.auth(f.provider, A, {accountName: 'other'}), /did not accept/);
  assert.equal(f.signs(), 0);
  assert.deepEqual(f.calls, ['/wallet/login/challenge']);
});


test('explicit existing account name preserves its device-backed messaging mode', async () => {
  const f = await fixture({identities: ['bob', 'alice']});
  const result = await f.auth(f.provider, A, {accountName: ' Alice '});
  assert.equal(result.identity, 'alice');
  assert.equal(result.walletOnly, false);
  assert.deepEqual(f.keyReads, ['alice']);
  assert.deepEqual(f.calls, ['/wallet/login/challenge', '/wallet/login']);
  assert.equal(f.signs(), 1);
});

test('explicit existing account never uses a different local identity key', async () => {
  const f = await fixture({identities: ['bob']});
  const result = await f.auth(f.provider, A, {accountName: 'alice'});
  assert.equal(result.walletOnly, true);
  assert.deepEqual(f.keyReads, ['alice']);
  assert.deepEqual(f.calls, ['/wallet/login/challenge', '/wallet/login']);
});


test('named returning account with incomplete device keys remains wallet-only', async () => {
  const f = await fixture({partialKeys:true});
  const result = await f.auth(f.provider,A,{accountName:'alice'});
  assert.equal(result.identity,'alice');
  assert.equal(result.walletOnly,true);
  assert.deepEqual(f.keyReads,['alice']);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login']);
  assert.equal(f.signs(),1);
});

test('named returning account storage failure stops before signature or setup', async () => {
  const f = await fixture({storageFailure:true});
  await assert.rejects(f.auth(f.provider,A,{accountName:'alice'}),/Synthetic identity storage failure/);
  assert.deepEqual(f.keyReads,['alice']);
  assert.deepEqual(f.calls,['/wallet/login/challenge']);
  assert.equal(f.signs(),0);
});


test('single saved identity rejected by gateway never silently enters setup or restore', async () => {
  const f = await fixture({status:403});
  await assert.rejects(f.auth(f.provider,A), /gateway rejected the saved messaging identities/);
  assert.deepEqual(f.calls,['/wallet/login/challenge']);
  assert.deepEqual(f.keyReads,[]);
  assert.equal(f.signs(),0);
});

test('named saved identity rejected by gateway never silently enters setup or restore', async () => {
  const f = await fixture({status:403});
  await assert.rejects(f.auth(f.provider,A,{accountName:'alice'}), /did not accept/);
  assert.deepEqual(f.calls,['/wallet/login/challenge']);
  assert.deepEqual(f.keyReads,[]);
  assert.equal(f.signs(),0);
});

test('pasted matching wallet on original device preserves device-backed mode', async () => {
  const f = await fixture({identities:['bob','alice']});
  const result = await f.auth(f.provider,A,{accountName:A});
  assert.equal(result.walletOnly,false);
  assert.deepEqual(f.keyReads,['alice']);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login']);
});
test('wallet-address login never loads unrelated saved keys', async () => {
  const f = await fixture({identities:['bob']});
  const result = await f.auth(f.provider,A,{accountName:A});
  assert.equal(result.walletOnly,true);
  assert.deepEqual(f.keyReads,['alice']);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login']);
});
test('wallet-address login storage failure revokes the issued session without setup', async () => {
  const f = await fixture({storageFailure:true});
  await assert.rejects(f.auth(f.provider,A,{accountName:A}),/Synthetic identity storage failure/);
  assert.deepEqual(f.keyReads,['alice']);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login','/wallet/logout']);
});

test('address-based login opens chat when the authenticated identity has local keys', async () => {
  const f = await fixture();
  const result = await f.auth(f.provider, A, {accountName: A});
  assert.equal(result.identity, 'alice');
  assert.equal(result.walletOnly, false);
});

test('wallet-address login expiring during local key read revokes the issued session', async () => {
  const f = await fixture({expireDuringKeyRead:true});
  await assert.rejects(f.auth(f.provider,A,{accountName:A}),/Messaging session expired/);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login','/wallet/logout']);
  assert.deepEqual(f.keyReads,['alice']);
});
test('wallet changed during post-login local key read revokes the issued session', async () => {
  const f = await fixture({walletChangeDuringKeyRead:true});
  await assert.rejects(f.auth(f.provider,A,{accountName:A}),/Connected wallet changed/);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login','/wallet/logout']);
  assert.deepEqual(f.keyReads,['alice']);
});
test('named session expiring during final wallet context check is revoked', async () => {
  const f = await fixture({expireDuringFinalContext:true});
  await assert.rejects(f.auth(f.provider,A,{accountName:'alice'}),/Messaging session expired/);
  assert.deepEqual(f.calls,['/wallet/login/challenge','/wallet/login','/wallet/logout']);
});
