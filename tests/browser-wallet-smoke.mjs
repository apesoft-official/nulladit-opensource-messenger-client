import { chromium } from 'playwright';
import { Wallet, verifyMessage } from 'ethers';
import assert from 'node:assert/strict';
const kind=process.env.NULLADIT_TEST_WALLET||'metamask';
assert.ok(['metamask','coinbase'].includes(kind));
const wallet=Wallet.createRandom();
const other=Wallet.createRandom();
const browser=await chromium.launch({headless:true});
const page=await browser.newPage();
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const requests=[];
page.on('requestfailed',r=>console.error('Request failed',new URL(r.url()).pathname,r.failure()?.errorText));
page.on('console',m=>{if(m.type()==='error')console.error('Browser error:',m.text());});
let gatewayHealth='valid';
let offers=0, signed=0, approved=false, sent=0;
let registeredIdentity=null, loginChallenge=null, setupChallenge=null;
let forceWalletOnly=false, forceLoginRejected=false;
const nonce='a'.repeat(64), token='b'.repeat(64), session='c'.repeat(64);
await page.exposeFunction('testSign',async(message,address)=>{
  assert.equal(address.toLowerCase(),wallet.address.toLowerCase());
  signed++; return wallet.signMessage(message);
});
await page.addInitScript(({address,other,kind})=>{
  const events={}; let account=other, chain='0x1'; window.__registrationPaid=sessionStorage.getItem("test-paid")==="yes"; window.__permissionRequests=0;
  const selected={isMetaMask:kind==='metamask',isCoinbaseWallet:kind==='coinbase',on:(name,fn)=>{events[name]=fn;},request:async({method,params})=>{
    if(method==='wallet_requestPermissions'){window.__permissionRequests++;throw Object.assign(new Error('this request method is not supported'),{code:4200});}
    if(method==='eth_chainId')return chain;
    if(method==='eth_blockNumber')return '0x1234';
    if(method==='wallet_switchEthereumChain'){chain=params[0].chainId;return null;}
    if(method==='eth_requestAccounts'){account=address;return [account];}
    if(method==='eth_accounts')return [account];
    if(method==='personal_sign')return window.testSign(...params);
    if(method==='eth_getBalance')return '0xde0b6b3a7640000';
    if(method==='eth_getCode') return '0x1234';
    if(method==='eth_sendTransaction') {
      window.__registrationTransaction=params[0];
      window.__registrationPaid=true; sessionStorage.setItem("test-paid","yes");
      return '0x'+'e'.repeat(64);
    }
    if(method==='eth_call' && params[0].to.toLowerCase()==='0x18918563bf8876db7951321ee5ef7318d8685706') {
      const values={'0x7ce91411':'0xdebbc5932516c6fc083b2f2b8aad823402f148b5','0x61d027b3':'0x36d65a0c504ff318be9ee6c04531d2ebc8217906','0x38463969':window.__registrationPaid?'0x1':'0x0','0x398daa85':'0x1'};
      return '0x'+BigInt(values[params[0].data.slice(0,10)]).toString(16).padStart(64,'0');
    }
    if(method==='eth_call' && params[0].to.toLowerCase()==='0xdebbc5932516c6fc083b2f2b8aad823402f148b5' && params[0].data.slice(0,10)==='0x4ce27318') return '0x'+(10n).toString(16).padStart(64,'0');
    if(method==='eth_call' && params[0].to.toLowerCase()==='0x332a8e2cee5398d52616fcabd87966010c5a7a82') {
      const selector=params[0].data.slice(0,10);
      if(selector==='0x95d89b41')return '0x'+ '4e554c4c3232'.padEnd(64,'0');
      if(selector==='0x313ce567')return '0x'+(18n).toString(16).padStart(64,'0');
    }
    if(method==='eth_call')return '0x'+(2n*10n**18n).toString(16).padStart(64,'0');
    throw Error('Unexpected wallet method '+method);
  }};
  const wrong={isMetaMask:kind==='coinbase',isCoinbaseWallet:kind==='metamask',request:async()=>{throw Error('Wrong provider selected');}};
  window.ethereum={providers:[wrong,selected],request:wrong.request};
  window.testAccountChange=(emit=true)=>{account=other;if(emit)events.accountsChanged?.([other]);};
},{address:wallet.address,other:other.address,kind});
await page.route('https://node.nulladit.org/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname;
  if(req.method()==='OPTIONS'){await route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'http://127.0.0.1:4173','Access-Control-Allow-Credentials':'true','Access-Control-Allow-Methods':'POST, GET, OPTIONS','Access-Control-Allow-Headers':'content-type'}});return;}
  const body=req.method()==='POST'?req.postDataJSON():{};
  requests.push(path);
  const expires=Math.floor(Date.now()/1000)+120;
  let result;
  if(path==='/setup/challenge')result=setupChallenge={nonce,expires,message:['NULLADIT — Wallet Access Request','Action: Start NULLADIT account setup','Purpose: Open a short-lived setup session so you can choose a messaging account name.','What this approves: Temporary authorization to continue account setup for this wallet.','What this does not do: This request alone does not create an account, lock a name, send a blockchain transaction, transfer funds, or approve tokens.','Review: Approve only if you opened https://nulladit.org and chose Create account.','Origin: https://nulladit.org','Wallet: '+wallet.address,'Network: ZKsync Era Mainnet (Chain ID: 324)','Nonce: '+nonce,'Expires (UTC): '+new Date(expires*1000).toISOString()].join('\n')};
  else if(path==='/setup/authenticate'){assert.equal(verifyMessage(setupChallenge.message,body.signature).toLowerCase(),wallet.address.toLowerCase());result={token,wallet:wallet.address,expires,messaging_registrar:"0x18918563bf8876db7951321ee5ef7318d8685706"};}
  else if(path==='/setup/name'){offers++;result={offer_token:'d'.repeat(64),network_name:'Cedar Loon '+(4827+offers),expires_at:expires,locked:false};}
  else if(path==='/setup/register'){
    const id=body.network_name.toLowerCase().replaceAll(' ','-');
    const message=['NULLADIT — Permanent Account Name Request','Action: Permanently reserve the displayed NULLADIT name','Purpose: Attach this permanent public network name to your NULLADIT account.','What this approves: The exact account and name shown below become permanently bound to this wallet.','What this does not do: It does not send a blockchain transaction, transfer funds, approve tokens, or reveal message contents.','Review: This name cannot be changed, transferred, or reused. Approve only if you chose this name on https://nulladit.org.','Origin: https://nulladit.org','Wallet: '+wallet.address.toLowerCase(),'Account: '+id,'Name: '+body.network_name,'Network: ZKsync Era Mainnet (Chain ID: 324)','Offer token (one-time request ID; not a payment): '+body.offer_token].join('\n');
    assert.equal(verifyMessage(message,body.wallet_signature).toLowerCase(),wallet.address.toLowerCase());
    assert.ok(body.signed_registration.signature);
    registeredIdentity=id;
    result={registered:true,identity:id,network_name:body.network_name,wallet:wallet.address,fee_waived:true,session:{token:session,expires}};
  }else if(path==='/wallet/login/challenge'){
    if (forceLoginRejected || !registeredIdentity || (body.identity && (forceWalletOnly || body.identity!==registeredIdentity))) return route.fulfill({status:403,json:{error:'Request rejected'},headers:{'Access-Control-Allow-Origin':'http://127.0.0.1:4173','Access-Control-Allow-Credentials':'true'}});
    assert.equal(body.wallet.toLowerCase(),wallet.address.toLowerCase());
    const challengeIdentity=body.identity || 'Existing account linked to this wallet';
    loginChallenge={nonce,expires,message:['NULLADIT — Wallet Access Request','Action: Sign in to an existing NULLADIT messaging account','Purpose: Unlock this browser session so you can use NULLADIT messaging with this existing account.','What this approves: A temporary messaging login session for this account.','What this does not do: It does not send a blockchain transaction, transfer funds, approve tokens, create an account, or decrypt messages by itself.','Review: Approve only if you opened https://nulladit.org and started messaging sign-in.','Origin: https://nulladit.org','Account: '+challengeIdentity,'Wallet: '+wallet.address,'Network: ZKsync Era Mainnet (Chain ID: 324)','Nonce: '+nonce,'Expires (UTC): '+new Date(expires*1000).toISOString()].join('\n')};
    result=loginChallenge;
  }else if(path==='/wallet/login'){
    assert.equal(body.identity,forceWalletOnly?undefined:registeredIdentity);assert.equal(body.nonce,loginChallenge.nonce);
    assert.equal(verifyMessage(loginChallenge.message,body.signature).toLowerCase(),wallet.address.toLowerCase());
    result={token:session,identity:registeredIdentity,expires};
  }else if(path==='/contacts'){
    assert.equal(body.session_token,session);
    if(body.signed){assert.ok(body.signed.signature);approved=body.signed.payload.action==='approve';result={accepted:true};}
    else result={identity:registeredIdentity,contacts:approved?[{identity:'test-recipient',mutual:false}]:[]};
  }
  else if(path==='/submit'){assert.equal(body.session_token,session);assert.ok(approved);assert.ok(body.signed.signature);assert.ok(!JSON.stringify(body).includes('private smoke message'));sent++;result={accepted:true,index:sent};}
  else if(path==='/inbox'){assert.equal(body.session_token,session);assert.ok(body.signed.signature);result={messages:[]};}
  else if(path==='/health') {
    if (gatewayHealth==='unavailable') return route.fulfill({status:404,json:{error:'synthetic gateway unavailable'},headers:{'Access-Control-Allow-Origin':'http://127.0.0.1:4173'}});
    const headers=await req.allHeaders();
    assert.equal(req.method(),'GET');
    for(const key of ['authorization','cookie','referer']) assert.equal(headers[key],undefined,'health must omit '+key);
    result=gatewayHealth==='valid'?{service:'NULLADIT',status:'experimental-local-preview'}:
      gatewayHealth==='reported-public'?{service:'NULLADIT',node_enabled:true,network_mode:'public',node:'a'.repeat(64)}:
      gatewayHealth==='malformed'?{service:'NULLADIT',status:'unknown'}:{service:'unexpected',status:'ok'};
  }
  else if(path.endsWith('/logout'))result={revoked:true};
  else {await route.fulfill({status:404,body:'{}'});return;}
  await route.fulfill({json:result,headers:{'Access-Control-Allow-Origin':'http://127.0.0.1:4173','Access-Control-Allow-Credentials':'true'}});
});
await page.route('https://api.coinbase.com/v2/prices/ETH-CAD/spot',route=>route.fulfill({
  status:200,contentType:'application/json',body:JSON.stringify({data:{base:'ETH',currency:'CAD',amount:'2500.00'}})
}));
async function connectConfirmedWallet(){
  let prompt;
  const handle=async dialog=>{prompt={type:dialog.type(),message:dialog.message()};await dialog.accept();};
  page.once('dialog',handle);
  try {
    await page.locator('#connect-and-authenticate').click();
    await page.locator('[data-tab=contacts]').waitFor();
    assert.equal(prompt?.type,'confirm');
    assert.ok(prompt.message.includes(wallet.address));
  } finally {page.off('dialog',handle);}
}
try{
  await page.goto('http://127.0.0.1:4173/?client=1');
  assert.equal(await page.locator('#landing-header').isVisible(), false);
  await page.locator('#wallet-choice').selectOption(kind);
  await connectConfirmedWallet();
  await page.locator('[data-tab=contacts]').waitFor();
  assert.equal(await page.evaluate(()=>window.__permissionRequests),1,'unsupported account picker must be followed by explicit address confirmation');
  assert.equal(signed,0,'no local-only wallet signature before gateway authentication');
  await page.evaluate(()=>window.testAccountChange(false));
  await page.locator('#connect-and-authenticate').waitFor({timeout:6000});
  assert.equal(await page.locator('#create-messaging-account').count(),0);
  await page.reload();
  await page.locator('#wallet-choice').selectOption(kind);
  await connectConfirmedWallet();
  await page.locator('[data-tab=contacts]').click();
  await page.getByRole('button',{name:'Check my contacts'}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Messaging sign-in'}).count(),0);
  assert.equal(signed,0,'returning sign-in was rejected before the gateway issued a challenge');
  assert.equal(signed,0,'no local-only signature is requested on return');
  // Local preferences are only rendered inside an authenticated contacts view.
  assert.equal(await page.locator('#wallet-whitelist-form').count(),0);
  const beforeContactCheck=requests.length;
  await page.getByRole('button',{name:'Check my contacts'}).click();
  await page.getByText(/Contact check incomplete:/).waitFor();
  assert.deepEqual(requests.slice(beforeContactCheck).filter(p=>p.startsWith('/wallet/')||p.startsWith('/setup/')),['/wallet/login/challenge']);
  assert.equal(signed,0,'rejected contact login must not request a signature');
  assert.equal(await page.locator('#wallet-whitelist-form').count(),0);
  for(const tab of ['my-node','active-nodes','wallet','updates','governance','settings','messages']){
    await page.locator('[data-tab='+tab+']').click();
    assert.equal(await page.locator('[data-tab='+tab+']').getAttribute('aria-current'),'page');
    if(tab==='active-nodes'){
      const beforeHealthSignatures=signed;
      await page.getByRole('heading',{name:'Apesoft Canada Frankfurt · founding gateway',exact:true}).waitFor();
      await page.getByText('Endpoint: https://node.nulladit.org',{exact:true}).waitFor();
      await page.getByText('Gateway responding; node unverified',{exact:true}).waitFor();
      assert.equal(await page.locator('#auto-select').isDisabled(),true);
      await page.getByText('Directory unavailable',{exact:true}).waitFor();
      for(const mode of ['unavailable','unexpected','malformed']){
        gatewayHealth=mode;
        await page.locator('#refresh-active-nodes').click();
        await page.getByText('Not confirmed active',{exact:true}).waitFor();
        assert.equal(await page.getByText('Gateway responding; node unverified',{exact:true}).count(),0);
      }
      gatewayHealth='reported-public';
      await page.locator('#refresh-active-nodes').click();
      await page.getByText('Reports public mode; identity unverified',{exact:true}).waitFor();
      await page.getByText(/Reported node ID \(unverified\)/).waitFor();
      assert.equal(await page.locator('#auto-select').isDisabled(),true);
      gatewayHealth='valid';
      await page.locator('#refresh-active-nodes').click();
      await page.getByText('Gateway responding; node unverified',{exact:true}).waitFor();
      assert.equal(signed,beforeHealthSignatures,'health checks must not request wallet signatures');
      console.log('Founding gateway: reachability, failures, malformed response and self-reported public mode passed; identity remains unverified');
    }
    if(tab==='wallet'){await page.locator('#read-balances').click();await page.getByText(/Read-only values from the connected wallet RPC/).waitFor();await page.getByText(/CAD value:/).first().waitFor();}
  }
  assert.equal(await page.locator('.brand-home').getAttribute('href'),'https://nulladit.org/');
  assert.equal(await page.locator('#connect-node').count(),0);
  assert.equal(requests.includes('/wallet/login'),false);
  assert.equal(signed,0);
  await page.getByRole('button',{name:'Create NULLADIT network account'}).click();
  await page.locator('#generate-setup-name').click();
  await page.getByRole('heading',{name:'Cedar Loon 4829'}).waitFor();
  await page.locator('#lock-setup-name').click();
  const paymentReview=page.getByRole('dialog');
  await paymentReview.waitFor();
  await paymentReview.getByText('Register one NULLADIT messaging account',{exact:true}).waitFor();
  await paymentReview.getByText('ZKsync Era Mainnet · Chain ID 324',{exact:true}).waitFor();
  await paymentReview.getByText('US$0.00 · fee-exempt (0.0 ETH)',{exact:true}).waitFor();
  await paymentReview.getByText('0x18918563bf8876db7951321ee5ef7318d8685706',{exact:true}).waitFor();
  await paymentReview.getByText('0x36d65a0c504ff318be9ee6c04531d2ebc8217906',{exact:true}).waitFor();
  await paymentReview.getByRole('button',{name:'Continue to wallet'}).click();
  await page.getByText(/Registration submitted/).waitFor();
  const registrationTransaction=await page.evaluate(()=>({paid:window.__registrationPaid,transaction:window.__registrationTransaction}));
  assert.equal(registrationTransaction.paid,true);
  assert.equal(registrationTransaction.transaction.to.toLowerCase(),'0x18918563bf8876db7951321ee5ef7318d8685706');
  assert.equal(BigInt(registrationTransaction.transaction.value),0n);
  assert.ok(registrationTransaction.transaction.data.startsWith('0xd66d6c10'));
  await page.locator('#lock-setup-name').click();
  await page.locator('.chat-panel').waitFor();
  assert.equal(await page.locator('#show-key, #contact-form').count(),0);
  await page.locator('[data-tab=contacts]').click();
  // Preserve local preference coverage after authenticated registration. Rendering
  // recreates the collapsed details element, so reopen it before each action.
  async function openLocalPreferences(){
    const summary=page.getByText('Local wallet preferences',{exact:true});
    await summary.waitFor();
    if(!await summary.evaluate(el=>el.parentElement.open))await summary.click();
  }
  await openLocalPreferences();
  await page.getByLabel('Wallet to whitelist').fill(other.address);
  await page.getByRole('button',{name:'Add wallet'}).click();
  await openLocalPreferences();
  await page.getByText('Wallet added locally',{exact:true}).waitFor();
  await page.locator('[data-remove-wallet]').click();
  await openLocalPreferences();
  await page.getByText('Local approval removed',{exact:true}).waitFor();
  await page.getByLabel('Wallet to whitelist').fill(other.address);
  await page.getByRole('button',{name:'Add wallet'}).click();
  await openLocalPreferences();
  page.once('dialog',d=>d.accept());
  await page.locator('#clear-local-whitelist').click();
  await openLocalPreferences();
  await page.getByText('Local approvals deleted',{exact:true}).waitFor();
  await page.locator('#show-key').click();
  await page.locator('.contact-panel p').filter({hasText:/^[A-Za-z0-9+/]{43}=$/}).waitFor();
  const key=await page.evaluate(async()=>{const k=await crypto.subtle.generateKey({name:'X25519'},true,['deriveBits']);return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('raw',k.publicKey))));});
  await page.getByLabel('Their permanent account ID').fill('test-recipient');
  await page.getByLabel('Their public encryption key').fill(key);
  await page.getByLabel('I verified this key independently').check();
  assert.equal(await page.getByLabel('Their permanent account ID').inputValue(),'test-recipient');
  assert.equal(await page.getByLabel('Their public encryption key').inputValue(),key);
  assert.equal(await page.getByLabel('I verified this key independently').isChecked(),true);
  await page.getByRole('button',{name:'Approve contact'}).click();
  await page.getByText('Approval accepted and saved on this device. Your contact must also approve you.',{exact:true}).waitFor();
  await page.locator('[data-tab=messages]').click();
  await page.getByLabel('Message (maximum 500 Unicode characters)',{exact:true}).fill('private smoke message');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await page.getByText('Gateway accepted ciphertext',{exact:true}).waitFor();
  await page.locator('#refresh-inbox').click();
  await page.getByText('Inbox refreshed',{exact:true}).waitFor();
  assert.equal(approved,true);assert.equal(sent,1);assert.equal(signed,2);
  const readDeviceKey=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
    const open=indexedDB.open('nulladit-preview-identity-v1',1);
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{const db=open.result;const tx=db.transaction('identities','readonly');
      const req=tx.objectStore('identities').getAll();
      req.onerror=()=>reject(req.error);
      req.onsuccess=async()=>{try{assertSingle(req.result);const record=req.result[0];const raw=await crypto.subtle.exportKey('raw',record.keys.encryption.publicKey);resolve({identity:record.identity,key:btoa(String.fromCharCode(...new Uint8Array(raw)))});}catch(e){reject(e);}finally{db.close();}};
    };
    function assertSingle(records){if(records.length!==1)throw Error('Expected exactly one stored identity');}
  }));
  const original=await readDeviceKey(), beforeReturn=requests.length;
  await page.reload();
  await page.locator('#wallet-choice').selectOption(kind);
  await connectConfirmedWallet();
  assert.deepEqual(requests.slice(beforeReturn).filter(p=>p.startsWith('/wallet/')), []);
  await page.locator('#connect-node').click();
  await page.locator('.chat-panel').waitFor();
  assert.deepEqual(requests.slice(beforeReturn).filter(p=>p.startsWith('/wallet/')||p.startsWith('/setup/')),['/wallet/login/challenge','/wallet/login']);
  assert.deepEqual(await readDeviceKey(),original);
  await page.locator('.chat-body .bubble').filter({hasText:'private smoke message'}).waitFor();
  assert.equal(await page.locator('#withdraw-contact, #contact-form, #show-key').count(),0);
  await page.locator('[data-tab=contacts]').click();
  assert.equal(await page.locator('#withdraw-contact').count(),1,'approved contact restored after reload');
  await page.getByText('test-recipient · Awaiting their approval',{exact:true}).waitFor();
  assert.equal(sent,1,'restoring history must not resubmit');
  assert.equal(signed,3,'one login challenge signature is added on return');
  console.log('PASS named returning login preserves original key, history and contact without setup');
  // Reproduce a gateway that rejects named lookup but recognizes the wallet.
  forceWalletOnly=true;
  const beforeWalletOnly=requests.length;
  await page.reload();
  await page.locator('#wallet-choice').selectOption(kind);
  await connectConfirmedWallet();
  forceLoginRejected=true;
  await page.locator('#connect-node').click();
  await page.getByText(/Messaging sign-in incomplete:/).waitFor();
  assert.deepEqual(requests.slice(beforeWalletOnly).filter(p=>p.startsWith('/wallet/')||p.startsWith('/setup/')),['/wallet/login/challenge','/wallet/login/challenge']);
  assert.equal(signed,3,'rejected lookup does not request a signature');
  assert.deepEqual(await readDeviceKey(),original);
  await page.locator('#connect-node').waitFor();
  await page.locator('#create-messaging-account').waitFor();
  forceLoginRejected=false;
  const beforeRetry=requests.length;
  await page.locator('#connect-node').click();
  await page.locator('.chat-panel').waitFor();
  assert.deepEqual(requests.slice(beforeRetry).filter(p=>p.startsWith('/wallet/')||p.startsWith('/setup/')),['/wallet/login/challenge','/wallet/login/challenge','/wallet/login']);
  assert.deepEqual(await readDeviceKey(),original);
  await page.locator('.chat-body .bubble').filter({hasText:'private smoke message'}).waitFor();
  await page.locator('[data-tab=contacts]').click();
  await page.getByText('test-recipient · Awaiting their approval',{exact:true}).waitFor();
  assert.equal(sent,1);assert.equal(signed,4);
  console.log('PASS wallet-only fallback preserves original key, history and contact without setup');
  // Contact withdrawal now requires explicit confirmation, including cancellation.
  const dismissWithdrawal=page.waitForEvent('dialog').then(async dialog=>{assert.equal(dialog.type(),'confirm');assert.ok(dialog.message().includes('test-recipient'));await dialog.dismiss();});
  await Promise.all([dismissWithdrawal,page.locator('#withdraw-contact').click()]);
  assert.equal(approved,true,'cancelling withdrawal preserves approval');
  assert.equal(await page.locator('#withdraw-contact').count(),1);
  const confirmWithdrawal=page.waitForEvent('dialog').then(async dialog=>{assert.equal(dialog.type(),'confirm');assert.ok(dialog.message().includes('test-recipient'));await dialog.accept();});
  await Promise.all([confirmWithdrawal,page.locator('#withdraw-contact').click()]);
  await page.getByText('Approval withdrawn',{exact:true}).waitFor();
  assert.equal(approved,false);
  await page.evaluate(()=>window.testAccountChange());
  await page.locator('#connect-and-authenticate').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Browser wallet signatures, local whitelist, tabs, balances, setup, encrypted send, inbox, health, withdrawal and account invalidation passed');
}catch(error){console.error('Smoke test failure:',error);try{console.error('UI state:',await page.locator('body').innerText({timeout:3000}));}catch(stateError){console.error('UI state unavailable:',stateError.message);}console.error('Requests:',requests);console.error('Page errors:',errors);throw error;}finally{await browser.close();}
