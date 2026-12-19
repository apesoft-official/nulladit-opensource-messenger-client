import { chromium } from 'playwright';
import { Wallet, verifyMessage } from 'ethers';
import assert from 'node:assert/strict';
const kind=process.env.NULLADIT_TEST_WALLET||'metamask';
assert.ok(['metamask','coinbase'].includes(kind));
const feeExempt = process.env.NULLADIT_TEST_PAID_REGISTRATION !== '1';
const feeWei = feeExempt ? 0n : 10n ** 16n;
const feeLabel = feeExempt ? 'US$0.00 · fee-exempt (0.0 ETH)' : 'US$10.00 (0.01 ETH)';
const wallet=Wallet.createRandom();
const other=Wallet.createRandom();
const browser=await chromium.launch({headless:true});
const page=await browser.newPage();
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const requests=[];
const soundtrack = Buffer.alloc(44 + 12000 * 12 * 2);
soundtrack.write('RIFF');
soundtrack.writeUInt32LE(soundtrack.length - 8, 4);
soundtrack.write('WAVEfmt ', 8);
soundtrack.writeUInt32LE(16, 16);
soundtrack.writeUInt16LE(1, 20);
soundtrack.writeUInt16LE(1, 22);
soundtrack.writeUInt32LE(12000, 24);
soundtrack.writeUInt32LE(24000, 28);
soundtrack.writeUInt16LE(2, 32);
soundtrack.writeUInt16LE(16, 34);
soundtrack.write('data', 36);
soundtrack.writeUInt32LE(soundtrack.length - 44, 40);
for (let offset = 44; offset < soundtrack.length; offset += 2) {
  soundtrack.writeInt16LE(Math.round(16000 * Math.sin((offset - 44) * Math.PI * 220 / 12000)), offset);
}
await page.route('**/music/swc/playlist.json', route => route.fulfill({ json: ['01 - Test.mp3', '02 - Test.mp3'] }));
await page.route('**/music/swc/*.mp3', route => route.fulfill({ contentType: 'audio/wav', body: soundtrack }));
// Keep CI diagnostic labels fixed: never emit arbitrary URLs, query strings, request bodies or identifiers.
function diagnosticClass(raw) {
  try {
    const u = new URL(raw);
    if (u.origin === 'http://127.0.0.1:4173') {
      if (u.pathname === '/') return 'fixture-page';
      if (u.pathname === '/music/swc/playlist.json') return 'fixture-playlist';
      if (u.pathname.startsWith('/music/swc/')) return 'fixture-audio';
      return 'fixture-static';
    }
    if (u.origin === 'https://node.nulladit.org') {
      const routes = ['/setup/challenge','/setup/authenticate','/setup/name','/setup/register','/wallet/login/challenge','/wallet/login','/contacts','/submit','/inbox','/health'];
      return routes.includes(u.pathname) ? `fixture-gateway:${u.pathname}` : 'fixture-gateway:other';
    }
    if (u.origin === 'https://api.coinbase.com') return 'fixture-price';
  } catch {}
  return 'other-resource';
}
for (const [url,label] of [
  ['http://127.0.0.1:4173/?token=secret','fixture-page'],
  ['https://node.nulladit.org/contacts?wallet=secret','fixture-gateway:/contacts'],
  ['https://node.nulladit.org/secret-id','fixture-gateway:other'],
  ['https://example.invalid/secret','other-resource'],
  ['not-a-url','other-resource'],
  ['http://127.0.0.1:4173/music/swc/secret.mp3','fixture-audio']
]) assert.equal(diagnosticClass(url),label);
page.on('requestfailed',r=>console.error('Request failed',diagnosticClass(r.url()),r.resourceType()));
page.on('response',r=>{
  if(r.status() >= 400) console.error('HTTP diagnostic',r.status(),diagnosticClass(r.url()),r.request().resourceType());
});
page.on('console',m=>{if(m.type()==='error')console.error('Browser error:',m.text());});
let offers=0, signed=0, approved=false, sent=0;
let returnedApproval = false, receivedEnvelope;
let throttleFirstNameOffer = true;
let approvalReads = 0, throttleApprovalRead = false;
let approvalWrites = 0;
let receiptSignatures = 0, wrongReceiptSigner = false;
let registeredIdentity=null, loginChallenge=null, setupChallenge=null;
let healthUpdates;
let independentReports = [];
await page.route('http://127.0.0.1:4173/api/node-reports', route => route.fulfill({json:{
  version:1, reports:[{id:'ab'.repeat(32), site:'sfo3', observed_at:Math.floor(Date.now()/1000),
  aurora_staging_release:'e379cd034104f9d9f40fbf09290d02e2cf4ca866',
  ...(healthUpdates ? {aurora_staging_profile:'nulladit-signal-hybrid-v3-kyber1024-spqr-mlkem768',aurora_receipt_key:true} : {}),
  release:'fixture-2.3.1', mode:healthUpdates ? 'public' : 'preview', installed_updates:healthUpdates || []}, ...independentReports]
}}));
let earlyAccess = false;
let accepted = false;
let expireNextSetup = false;
const nonce='a'.repeat(64), token='b'.repeat(64), session='c'.repeat(64);
const checkingRegistration = 'Transaction included on ZKsync Era. Checking your registration. Do not pay again.';
const eraReady = 'Registration confirmed on ZKsync Era. Do not pay again.';
await page.exposeFunction('testSign',async(message,address)=>{
  assert.equal(address.toLowerCase(),wallet.address.toLowerCase());
  if (message.startsWith('NULLADIT — View saved registration\n')) {
    receiptSignatures++;
    return (wrongReceiptSigner ? other : wallet).signMessage(message);
  }
  signed++; return wallet.signMessage(message);
});
await page.addInitScript(({address,other,kind,feeExempt,feeWei})=>{
  const events={}; let account=other, chain='0x1'; window.__registrationPaid=sessionStorage.getItem("test-paid")==="yes"; window.__permissionRequests=0;
  window.testReceiptStage = sessionStorage.getItem('test-receipt-stage') || 'pending';
  window.testSetReceiptStage = stage => {
    window.testReceiptStage = stage;
    sessionStorage.setItem('test-receipt-stage', stage);
  };
  window.testPaymentRequests = Number(sessionStorage.getItem('test-payment-requests') || 0);
  window.testAccountReads = 0;
  const selected={isMetaMask:kind==='metamask',isCoinbaseWallet:kind==='coinbase',on:(name,fn)=>{events[name]=fn;},request:async({method,params})=>{
    if(method==='wallet_requestPermissions'){
      assertMetaMaskPermissionRequest(params);
      window.__permissionRequests++;
      account=address;
      return [{ parentCapability: 'eth_accounts' }];
    }
    if(method==='eth_chainId')return chain;
    if(method==='eth_blockNumber')return '0x1234';
    if(method==='wallet_switchEthereumChain'){chain=params[0].chainId;return null;}
    if(method==='eth_requestAccounts'){account=address;return [account];}
    if(method==='eth_accounts'){
      window.testAccountReads++;
      if (window.testTemporaryWalletReadFailure) throw Error('Temporary provider error');
      return [account];
    }
    if(method==='personal_sign')return window.testSign(...params);
    if(method==='eth_getBalance')return '0xde0b6b3a7640000';
    if(method==='eth_getCode') return '0x1234';
    if(method==='eth_getTransactionReceipt') {
      if(window.testReceiptStage==='pending') return null;
      return { transactionHash: '0x'+'e'.repeat(64), from: address, to: '0x18918563bf8876db7951321ee5ef7318d8685706', status: '0x1', blockNumber: '0x1234' };
    }
    if(method==='eth_getBlockByNumber') return { number: window.testReceiptStage==='finalized' ? '0x1234' : '0x1233' };
    if(method==='eth_sendTransaction') {
      window.testPaymentRequests++;
      sessionStorage.setItem('test-payment-requests', String(window.testPaymentRequests));
      window.__registrationTransaction=params[0];
      window.__registrationPaid=true; sessionStorage.setItem("test-paid","yes");
      return '0x'+'e'.repeat(64);
    }
    if(method==='eth_call' && params[0].to.toLowerCase()==='0x18918563bf8876db7951321ee5ef7318d8685706') {
      const registered = window.__registrationPaid && window.testReceiptStage==='included' && params[1]==='latest';
      const values={'0x7ce91411':'0xdebbc5932516c6fc083b2f2b8aad823402f148b5','0x61d027b3':'0x36d65a0c504ff318be9ee6c04531d2ebc8217906','0x38463969':registered?'0x1':'0x0','0x398daa85':feeExempt?'0x1':'0x0'};
      return '0x'+BigInt(values[params[0].data.slice(0,10)]).toString(16).padStart(64,'0');
    }
    if(method==='eth_call' && params[0].to.toLowerCase()==='0xdebbc5932516c6fc083b2f2b8aad823402f148b5') {
      const prices = { '0x4ce27318': 10n, '0x5b9d2b61': BigInt(feeWei) };
      const price = prices[params[0].data.slice(0,10)];
      if (price !== undefined) return '0x' + price.toString(16).padStart(64,'0');
    }
    if(method==='eth_call' && params[0].to.toLowerCase()==='0x332a8e2cee5398d52616fcabf87966010c5a7a82') {
      const selector=params[0].data.slice(0,10);
      if(selector==='0x95d89b41') return '0x'+(32n).toString(16).padStart(64,'0')+(6n).toString(16).padStart(64,'0')+'4e554c4c3232'.padEnd(64,'0');
      if(selector==='0x313ce567') return '0x'+(18n).toString(16).padStart(64,'0');
      if(selector==='0x70a08231') return '0x'+(2n*10n**18n).toString(16).padStart(64,'0');
    }
    if(method==='eth_call')return '0x'+(2n*10n**18n).toString(16).padStart(64,'0');
    throw Error('Unexpected wallet method '+method);
  }};
  function assertMetaMaskPermissionRequest(params) {
    if (kind !== 'metamask' || !params?.[0]?.eth_accounts) throw Error('Unexpected account picker');
  }
  const wrong={isMetaMask:kind==='coinbase',isCoinbaseWallet:kind==='metamask',request:async()=>{throw Error('Wrong provider selected');}};
  window.ethereum={providers:[wrong,selected],request:wrong.request};
  window.testAccountChange=(emit=true)=>{account=other;if(emit)events.accountsChanged?.([other]);};
  window.testReannounceAccount=()=>events.accountsChanged?.([account]);
  const swc = window.testSwc = { decks: [], gains: [], captureRequests: 0 };
  const nativeAudio = window.Audio;
  window.Audio = function () {
    const deck = new nativeAudio();
    swc.decks.push(deck);
    return deck;
  };
  const createGain = AudioContext.prototype.createGain;
  AudioContext.prototype.createGain = function () {
    const gain = createGain.call(this);
    swc.gains.push(gain);
    return gain;
  };
  const createAnalyser = AudioContext.prototype.createAnalyser;
  AudioContext.prototype.createAnalyser = function () {
    return swc.analyser = createAnalyser.call(this);
  };
  function rejectCapture() {
    swc.captureRequests++;
    return Promise.reject(new Error('Unexpected capture request'));
  }
  navigator.mediaDevices.getDisplayMedia = rejectCapture;
  navigator.mediaDevices.getUserMedia = rejectCapture;
  const remoteVoice = { lang: 'en-US', localService: false, default: true };
  const localVoice = { lang: 'en-US', localService: true };
  const playback = window.testPlayback = { localVoiceAvailable: false, spoken: [], cancelled: 0 };
  Object.defineProperty(window, 'speechSynthesis', { value: {
    getVoices: () => playback.localVoiceAvailable ? [remoteVoice, localVoice] : [remoteVoice],
    speak: utterance => playback.spoken.push(utterance),
    cancel: () => playback.cancelled++,
  } });
  window.SpeechSynthesisUtterance = class {
    constructor(text) { this.text = text; }
  };
},{address:wallet.address,other:other.address,kind,feeExempt,feeWei:feeWei.toString()});
await page.route('https://node.nulladit.org/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname;
  if(req.method()==='OPTIONS'){await route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'http://127.0.0.1:4173','Access-Control-Allow-Credentials':'true','Access-Control-Allow-Methods':'POST, GET, OPTIONS','Access-Control-Allow-Headers':'content-type'}});return;}
  const body=req.method()==='POST'?req.postDataJSON():{};
  requests.push(path);
  const expires=Math.floor(Date.now()/1000)+120;
  let result;
  if(path==='/setup/challenge')result=setupChallenge={nonce,expires,message:['NULLADIT — Wallet Access Request','Action: Start NULLADIT account setup','Purpose: Open a short-lived setup session so you can choose a messaging account name.','What this approves: Temporary authorization to continue account setup for this wallet.','What this does not do: This request alone does not create an account, lock a name, send a blockchain transaction, transfer funds, or approve tokens.','Review: Approve only if you opened https://nulladit.org and chose Create account.','Origin: https://nulladit.org','Wallet: '+wallet.address,'Network: ZKsync Era Mainnet (Chain ID: 324)','Nonce: '+nonce,'Expires (UTC): '+new Date(expires*1000).toISOString()].join('\n')};
  else if(path==='/setup/authenticate'){
    assert.equal(verifyMessage(setupChallenge.message,body.signature).toLowerCase(),wallet.address.toLowerCase());
    result={token,wallet:wallet.address,expires:expireNextSetup ? expires-112 : expires,messaging_registrar:"0x18918563bf8876db7951321ee5ef7318d8685706"};
    expireNextSetup = false;
  }
  else if(path==='/setup/name' && body.registration_only){
    assert.equal(body.token, token);
    assert.equal(earlyAccess, true);
    accepted ||= await page.evaluate(() => window.__registrationPaid && window.testReceiptStage==='included');
    result={wallet:wallet.address,registrar:'0x18918563bf8876db7951321ee5ef7318d8685706',
      messaging_registration:'era-permanent-v1',accepted};
  }
  else if(path==='/setup/name'){
    if (throttleFirstNameOffer) {
      throttleFirstNameOffer = false;
      return route.fulfill({status:429,json:{},headers:{
        'Access-Control-Allow-Origin':'http://127.0.0.1:4173',
        'Access-Control-Allow-Credentials':'true',
        'Access-Control-Expose-Headers':'Retry-After',
        'Retry-After':'3',
      }});
    }
    offers++;
    result={offer_token:'d'.repeat(64),network_name:'Cedar Loon '+(4827+offers),expires_at:expires,locked:false};
    if(earlyAccess) Object.assign(result,{messaging_registration:'era-permanent-v1',registration_accepted:accepted});
  }
  else if(path==='/setup/register'){
    const id=body.network_name.toLowerCase().replaceAll(' ','-');
    const message=['NULLADIT — Permanent Account Name Request','Action: Permanently reserve the displayed NULLADIT name','Purpose: Attach this permanent public network name to your NULLADIT account.','What this approves: The exact account and name shown below become permanently bound to this wallet.','What this does not do: It does not send a blockchain transaction, transfer funds, approve tokens, or reveal message contents.','Review: This name cannot be changed, transferred, or reused. Approve only if you chose this name on https://nulladit.org.','Origin: https://nulladit.org','Wallet: '+wallet.address.toLowerCase(),'Account: '+id,'Name: '+body.network_name,'Network: ZKsync Era Mainnet (Chain ID: 324)','Offer token (one-time request ID; not a payment): '+body.offer_token].join('\n');
    assert.equal(verifyMessage(message,body.wallet_signature).toLowerCase(),wallet.address.toLowerCase());
    assert.ok(body.signed_registration.signature);
    registeredIdentity=id;
    assert.equal(accepted, true);
    result={registered:true,identity:id,network_name:body.network_name,wallet:wallet.address,fee_waived:feeExempt,
      registration_verified:!feeExempt,session:{token:session,expires}};
  }else if(path==='/wallet/login/challenge'){
    if (!body.identity) return route.fulfill({status:403,json:{error:'Request rejected'},headers:{'Access-Control-Allow-Origin':'http://127.0.0.1:4173','Access-Control-Allow-Credentials':'true'}});
    assert.equal(body.identity,registeredIdentity);assert.equal(body.wallet.toLowerCase(),wallet.address.toLowerCase());
    loginChallenge={nonce,expires,message:['NULLADIT — Wallet Access Request','Action: Sign in to an existing NULLADIT messaging account','Purpose: Unlock this browser session so you can use NULLADIT messaging with this existing account.','What this approves: A temporary messaging login session for this account.','What this does not do: It does not send a blockchain transaction, transfer funds, approve tokens, create an account, or decrypt messages by itself.','Review: Approve only if you opened https://nulladit.org and started messaging sign-in.','Origin: https://nulladit.org','Account: '+registeredIdentity,'Wallet: '+wallet.address,'Network: ZKsync Era Mainnet (Chain ID: 324)','Nonce: '+nonce,'Expires (UTC): '+new Date(expires*1000).toISOString()].join('\n')};
    result=loginChallenge;
  }else if(path==='/wallet/login'){
    assert.equal(body.identity,registeredIdentity);assert.equal(body.nonce,loginChallenge.nonce);
    assert.equal(verifyMessage(loginChallenge.message,body.signature).toLowerCase(),wallet.address.toLowerCase());
    result={token:session,identity:registeredIdentity,expires};
  }else if(path==='/contacts'){
    assert.equal(body.session_token,session);
    if(body.signed){
      assert.ok(body.signed.signature);
      if (++approvalWrites === 1) return route.fulfill({status:503,json:{},headers:{
        'Access-Control-Allow-Origin':'http://127.0.0.1:4173','Access-Control-Allow-Credentials':'true'
      }});
      approved=body.signed.payload.action==='approve';result={accepted:true};
    }
    else {
      approvalReads++;
      if (throttleApprovalRead) {
        throttleApprovalRead = false;
        return route.fulfill({status:429,json:{},headers:{
          'Access-Control-Allow-Origin':'http://127.0.0.1:4173',
          'Access-Control-Allow-Credentials':'true',
          'Access-Control-Expose-Headers':'Retry-After',
          'Retry-After':'60',
        }});
      }
      result={identity:registeredIdentity,contacts:approved?[{identity:'test-recipient',mutual:returnedApproval}]:[]};
    }
  }
  else if(path==='/submit'){
    assert.equal(body.session_token,session);assert.ok(approved);assert.ok(body.signed.signature);
    assert.ok(!JSON.stringify(body).includes('private smoke message'));
    receivedEnvelope = body.signed.envelope;
    sent++;result={accepted:true,index:sent};
  }
  else if(path==='/inbox'){assert.equal(body.session_token,session);assert.ok(body.signed.signature);result={messages:[]};}
  else if(path==='/health')result={service:'NULLADIT',status:'experimental-local-preview',installed_updates:healthUpdates,
    ...(healthUpdates ? {node:'ab'.repeat(32), node_enabled:true, network_mode:'public', region:'sfo3'} : {}),
    messaging_registration:earlyAccess ? 'era-permanent-v1' : null};
  else if(path.endsWith('/logout'))result={revoked:true};
  else {await route.fulfill({status:404,body:'{}'});return;}
  await route.fulfill({json:result,headers:{'Access-Control-Allow-Origin':'http://127.0.0.1:4173','Access-Control-Allow-Credentials':'true'}});
});
await page.route('https://api.coinbase.com/v2/prices/ETH-CAD/spot',route=>route.fulfill({
  status:200,contentType:'application/json',body:JSON.stringify({data:{base:'ETH',currency:'CAD',amount:'2500.00'}})
}));
async function visitMetaMask() {
  const before = await page.evaluate(() => [window.__permissionRequests, window.testPaymentRequests]);
  const signatures = signed + receiptSignatures;
  const rechecked = await page.evaluate(async () => {
    document.documentElement.dispatchEvent(new PointerEvent('pointerleave', {pointerType:'mouse', relatedTarget:null}));
    window.dispatchEvent(new Event('blur'));
    Object.defineProperty(document, 'hidden', {configurable: true, value: true});
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
    const beforeVisible = window.testAccountReads;
    document.dispatchEvent(new Event('visibilitychange'));
    const beforeFocus = window.testAccountReads;
    window.dispatchEvent(new Event('focus'));
    await new Promise(resolve => requestAnimationFrame(resolve));
    return beforeFocus > beforeVisible && window.testAccountReads > beforeFocus;
  });
  assert.equal(await page.locator('#connect-and-authenticate').count(), 0, 'leaving the page must not sign out a connected wallet');
  assert.ok(rechecked, 'returning to the page rechecks the wallet');
  assert.deepEqual(await page.evaluate(() => [window.__permissionRequests, window.testPaymentRequests]), before);
  assert.equal(signed + receiptSignatures, signatures, 'no signature on focus');
}
try{
  await page.goto('http://127.0.0.1:4173/?client=1');
  assert.deepEqual(await page.evaluate(async () => ({
    walletChoice: localStorage.getItem('nulladit.wallet-kind'),
    paymentState: sessionStorage.getItem('test-paid'),
    hasDeviceKeys: (await indexedDB.databases()).some(db => db.name === 'nulladit-preview-identity-v1'),
  })), { walletChoice: null, paymentState: null, hasDeviceKeys: false });
  assert.equal(await page.locator('#landing-header').isVisible(), false);
  await page.locator('#wallet-choice').selectOption(kind);
  assert.match(await page.locator('.auth-card small').innerText(), /brief internet interruption can leave your messaging session active/i);
  assert.equal(await page.locator('#connect-and-authenticate').isDisabled(), true);
  await page.locator('#age-confirmation').check();
  await page.locator('#connect-and-authenticate').click();
  await page.locator('[data-tab=contacts]').waitFor();
  assert.equal(await page.evaluate(()=>window.__permissionRequests),kind==='metamask'?1:0,'only MetaMask opens the account picker');
  assert.equal(signed,0,'no local-only wallet signature before gateway authentication');
  if (kind === 'metamask') {
    await page.locator('#create-messaging-account:enabled').waitFor();
    await visitMetaMask();
    assert.ok(await page.getByRole('button', {name:'Register this wallet'}).isEnabled());
    await page.evaluate(async () => {
      window.testTemporaryWalletReadFailure = true;
      window.dispatchEvent(new Event('focus'));
      await new Promise(resolve => requestAnimationFrame(resolve));
      window.testTemporaryWalletReadFailure = false;
    });
    await visitMetaMask();
  }
  const desktopViewport = page.viewportSize();
  for (const viewport of [desktopViewport, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.waitForFunction(() => {
      const controls = document.querySelectorAll('#swc-music');
      const box = controls[0]?.getBoundingClientRect();
      return controls.length === 1 && box.width === 32 && box.height === 32 &&
        box.y >= 0 && box.y < 20 && window.innerWidth - box.right <= 16;
    }, undefined, { timeout: 5000 });
  }
  await page.setViewportSize(desktopViewport);
  await page.getByRole('button', { name: 'Play SWC', exact: true }).click();
  await page.getByRole('button', { name: 'Mute music', exact: true }).waitFor();
  assert.ok(await page.evaluate(() => window.testSwc.gains[0].gain.value > 0 && !window.testSwc.decks[0].muted));
  await page.getByRole('button', { name: 'Mute music', exact: true }).click();
  const mutedAt = await page.evaluate(() => window.testSwc.decks[0].currentTime);
  await page.waitForFunction(start => {
    const { decks, analyser, gains } = window.testSwc;
    const bins = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(bins);
    return !decks[0].paused && decks[0].currentTime > start + 0.08 &&
      gains[0].gain.value === 0 && bins.some(value => value > 20);
  }, mutedAt);
  await page.evaluate(()=>window.testAccountChange(false));
  await page.locator('#connect-and-authenticate').waitFor({timeout:6000});
  await page.getByRole('button', { name: 'Unmute music', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.testSwc.decks[0].paused), false);
  await page.evaluate(() => { window.testSwc.decks[0].currentTime = 11; });
  await page.waitForFunction(() => !window.testSwc.decks[1].paused);
  await page.waitForFunction(() => window.testSwc.decks[0].paused);
  await page.getByRole('button', { name: 'Unmute music', exact: true }).click();
  assert.ok(await page.evaluate(() => window.testSwc.gains[0].gain.value > 0));
  assert.equal(await page.evaluate(() => window.testSwc.captureRequests), 0);
  await page.getByRole('button', { name: 'Mute music', exact: true }).click();
  assert.equal(await page.evaluate(() => window.testSwc.decks[1].paused), false);
  assert.equal(await page.locator('#create-messaging-account').count(),0);
  await page.reload();
  await page.getByRole('button', { name: 'Play SWC', exact: true }).waitFor();
  assert.ok(await page.evaluate(() => window.testSwc.decks.every(deck => deck.paused)));
  await page.getByRole('button', { name: 'Play SWC', exact: true }).click();
  await page.getByRole('button', { name: 'Unmute music', exact: true }).waitFor();
  assert.match(await page.evaluate(() => window.testSwc.decks[0].src), /02%20-%20Test\.mp3$/);
  assert.equal(await page.evaluate(() => window.testSwc.gains[0].gain.value), 0);
  await page.locator('#wallet-choice').selectOption(kind);
  assert.equal(await page.locator('#connect-and-authenticate').isDisabled(), true);
  await page.locator('#age-confirmation').check();
  await page.locator('#connect-and-authenticate').click();
  await page.locator('[data-tab=contacts]').click();
  await page.getByRole('button',{name:'Register this wallet'}).waitFor();
  assert.equal(await page.locator('#check-my-contacts').count(),0);
  assert.equal(await page.getByRole('heading',{name:'Messaging sign-in'}).count(),0);
  assert.equal(signed,0,'returning sign-in was rejected before the gateway issued a challenge');
  assert.equal(signed,0,'no local-only signature is requested on return');
  assert.equal(await page.getByLabel('Wallet to whitelist').count(),0,
    'local whitelist controls stay hidden before messaging authentication');
  let directoryVisible = false;
  const directoryProbes = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (directoryVisible && url.origin === 'https://node.nulladit.org') directoryProbes.push(url.pathname);
  });
  for(const tab of ['my-node','active-nodes','wallet','updates','governance','settings','messages']){
    directoryVisible = tab === 'active-nodes';
    await page.locator('[data-tab='+tab+']').evaluate(button => button.click());
    assert.equal(await page.locator('[data-tab='+tab+']').getAttribute('aria-current'),'page');
    if(tab==='active-nodes') {
      await page.getByText('Gateway online', {exact:true}).waitFor();
      await page.getByText('Encryption profile unreported or unrecognized.', {exact:true}).waitFor();
      await page.getByText('Vorticavium wormholes', {exact:true}).waitFor();
      assert.equal(await page.locator('.node-title .update-emoji').count(),0);
      await page.locator('.node-production + .node-staging').waitFor();
      await page.locator('.node-production').getByText('Aurora Passage is fully live on SFO3.').waitFor();
      assert.equal(await page.locator('.node-production h4 > .update-emoji').textContent(),'🌌');
      assert.equal(await page.locator('.node-staging h4 > .update-emoji[title="Aurora Passage"]').textContent(),'🌌');
      await page.getByText('Public nodes with current signed reports · 0', {exact:true}).waitFor();
      const refresh = page.locator('#refresh-active-nodes:not([disabled])');
      await refresh.waitFor();
      await page.getByText('Installed update details and government-order status are unavailable.').waitFor();
      healthUpdates = [
        { title: 'Runtime release', version: '2.3.1', government_ordered: false },
        { title: 'Update A', government_ordered: true, claimed_jurisdiction: 'Example jurisdiction' },
        { title: 'Update B', government_ordered: true, claimed_jurisdiction: '<img src=x>' },
        { title: 'Update C', government_ordered: true },
        { title: 'Update D' },
      ];
      await refresh.click();
      await page.getByText('Apesoft SFO3 · San Francisco').waitFor();
      await page.getByText('Public nodes with current signed reports · 1', {exact:true}).waitFor();
      await page.getByText('Hybrid post-quantum encryption', {exact:true}).waitFor();
      await page.getByText('Receipt verification key advertised', {exact:true}).waitFor();
      await page.getByText('Message encryption suite unreported.', {exact:true}).waitFor();
      const updates = page.getByRole('region', { name: 'Installed updates' });
      await updates.getByText('Version 2.3.1', { exact: true }).waitFor();
      assert.equal(await updates.getByText('Government-ordered update', { exact: true }).count(), 3);
      assert.equal(await updates.getByText('No government-order flag reported.', { exact: true }).count(), 1);
      assert.equal(await updates.getByText('Government-order status unavailable.', { exact: true }).count(), 1);
      for (const jurisdiction of ['Example jurisdiction', '<img src=x>', 'Unspecified']) {
        await updates.getByText('Claimed jurisdiction: ' + jurisdiction, { exact: true }).waitFor();
      }
      assert.equal(await updates.locator('img').count(), 0, 'a reported jurisdiction must render as text');
      healthUpdates = undefined;
      await refresh.click();
      await updates.getByText('Installed update details and government-order status are unavailable.').waitFor();
      assert.equal(await updates.getByText('Government-ordered update', { exact: true }).count(), 0);
      const relay = page.locator('.node-card').filter({hasText:'Sample Relay'});
      independentReports = [{id:'cd'.repeat(32), site:null, name:'Sample Relay', mode:'public',
        observed_at:Math.floor(Date.now()/1000), release:'Pre-Aurora', installed_updates:[]}];
      await refresh.click();
      await relay.getByText('Pre-Aurora', {exact:false}).waitFor();
      assert.equal(await relay.locator('.node-production h4 > .update-emoji').textContent(),'🛡️');
      assert.equal(await relay.locator('.node-title .update-emoji').count(),0);
      independentReports[0].release = 'Otter Passage';
      await refresh.click();
      await relay.getByText('Otter Passage', {exact:false}).waitFor();
      assert.equal(await relay.locator('.node-production h4 > .update-emoji').textContent(),'🦦');
      independentReports = [];
      await refresh.click();
      await page.getByText('Public nodes with current signed reports · 0', {exact:true}).waitFor();
      assert.equal(await relay.count(),0);
      assert.deepEqual(directoryProbes, [], 'Active Nodes never contacts a gateway');
    }
    if(tab==='updates') {
      await page.getByText(/Awaiting a verified Aurora Passage election-opening transaction/).waitFor();
      assert.equal(await page.locator('#aurora-notice-countdown').count(), 0);
      const results = page.getByRole('link', { name: 'Frozen candidate and Frankfurt staging results' });
      const evidenceUrl = new URL(await results.getAttribute('href'));
      assert.equal(evidenceUrl.hostname, 'github.com');
      assert.equal(evidenceUrl.search, '');
    }
    if(tab==='wallet'){
      await page.locator('#read-balances').evaluate(button => button.click());
      await page.getByText(/Read-only values from the connected wallet RPC/).waitFor();
      await page.getByText(/CAD value:/).first().waitFor();
    }
  }
  assert.equal(await page.locator('.brand-home').getAttribute('href'),'https://nulladit.org/');
  const returningSignIn = page.locator('#connect-node');
  assert.equal(await returningSignIn.count(),1,'a tentative unregistered status must not conceal returning login');
  assert.equal(requests.includes('/wallet/login'),false);
  assert.equal(signed,0);
  const beforeRejectedLogin = requests.length;
  await returningSignIn.click();
  await page.getByRole('button',{name:'Retry message sign-in',exact:true}).waitFor();
  assert.ok(requests.slice(beforeRejectedLogin).includes('/wallet/login/challenge'));
  assert.ok(!requests.slice(beforeRejectedLogin).some(path=>path.startsWith('/setup/') || path==='/wallet/login'));
  assert.equal(signed,0,'rejected returning login does not sign or enter setup');
  if (kind === 'metamask') await page.setViewportSize({width:390,height:844});
  const beforeSetup = requests.length;
  const register = page.getByRole('button',{name:'Register this wallet',exact:true});
  await register.click();
  await page.getByText(/Account creation incomplete:.*429/).waitFor();
  assert.equal(await page.locator('#generate-setup-name').count(), 0);
  const retryReadyAt = Date.now() + 3100;
  await register.click();
  await page.getByText(/Account creation incomplete:.*429/).waitFor();
  assert.deepEqual(requests.slice(beforeSetup).filter(path=>path.startsWith('/setup/')),
    ['/setup/challenge','/setup/authenticate','/setup/name']);
  await page.waitForFunction(deadline => Date.now() >= deadline, retryReadyAt);
  await register.click();
  await page.getByRole('heading',{name:'Cedar Loon 4828'}).waitFor({timeout:5000});
  if (kind === 'metamask') {
    await visitMetaMask();
    assert.ok(await page.getByRole('heading',{name:'Cedar Loon 4828'}).isVisible());
  }
  assert.equal(signed,1);
  assert.deepEqual(requests.slice(beforeSetup).filter(path=>path.startsWith('/setup/')),
    ['/setup/challenge','/setup/authenticate','/setup/name','/setup/name']);
  assert.equal(await page.evaluate(()=>window.testPaymentRequests),0);
  await page.locator('#generate-setup-name').click();
  await page.getByRole('heading',{name:'Cedar Loon 4829'}).waitFor();
  await page.locator('#lock-setup-name').click();
  const paymentReview=page.getByRole('dialog');
  await paymentReview.waitFor();
  await paymentReview.getByText('Register one NULLADIT messaging account',{exact:true}).waitFor();
  await paymentReview.getByText('ZKsync Era Mainnet · Chain ID 324',{exact:true}).waitFor();
  await paymentReview.getByText(feeLabel,{exact:true}).waitFor();
  await paymentReview.getByText('Official NULLADIT Messaging Registration smart contract (wallet recipient)',{exact:true}).waitFor();
  await paymentReview.getByText('0x18918563bf8876db7951321ee5ef7318d8685706',{exact:true}).waitFor();
  await paymentReview.getByText('0x36d65a0c504ff318be9ee6c04531d2ebc8217906',{exact:true}).waitFor();
  const readButton = paymentReview.getByRole('button',{name:'Read aloud on this device'});
  const beforePlayback = requests.length;
  await readButton.click();
  await paymentReview.getByRole('status').getByText('No on-device English voice is available in this browser.').waitFor();
  assert.equal(await page.evaluate(() => window.testPlayback.spoken.length), 0);

  await page.evaluate(() => { window.testPlayback.localVoiceAvailable = true; });
  await readButton.click();
  const highlights = await page.evaluate(() => {
    const { spoken } = window.testPlayback;
    const currentWord = () => [...(CSS.highlights.get('nulladit-registration-word') ?? [])][0]?.toString();
    spoken[0].onboundary({ name: 'word', charIndex: 0 });
    const first = currentWord();
    spoken[0].onboundary({ name: 'word', charIndex: 7 });
    const second = currentWord();
    spoken[0].onboundary({ name: 'sentence', charIndex: 0 });
    const afterSentence = currentWord();
    let disclosure;
    for (let index = 0; index < spoken.length; index++) {
      const utterance = spoken[index];
      if (utterance.text.startsWith('Cancel if any detail differs.')) {
        utterance.onboundary({ name: 'word', charIndex: 14 });
        disclosure = currentWord();
      }
      utterance.onend();
    }
    return { first, second, afterSentence, disclosure, afterPlayback: currentWord() };
  });
  assert.deepEqual(highlights, {
    first: 'Review',
    second: 'registration',
    afterSentence: 'registration',
    disclosure: 'detail',
    afterPlayback: undefined,
  });
  const spoken = await page.evaluate(() => {
    const { spoken } = window.testPlayback;
    return spoken.map(({ text, voice }) => ({ text, local: voice.localService }));
  });
  assert.ok(spoken.every(part => part.local));
  assert.ok(spoken.some(part => part.text.includes('0x18918563bf8876db7951321ee5ef7318d8685706')));
  assert.ok(spoken.some(part => part.text.includes('replacement wallet requires a new registration fee')));

  await readButton.click();
  await page.evaluate(() => window.testPlayback.spoken.at(-1).onboundary({ name: 'word', charIndex: 0 }));
  assert.equal(await page.evaluate(() => CSS.highlights.has('nulladit-registration-word')), true);
  await paymentReview.getByRole('button',{name:'Stop reading'}).click();
  assert.equal(await page.evaluate(() => CSS.highlights.has('nulladit-registration-word')), false);
  assert.equal(await page.evaluate(() => window.testPlayback.cancelled), 1);
  await readButton.click();
  assert.equal(requests.length, beforePlayback);
  assert.equal(signed, 1);
  assert.equal(await page.evaluate(() => window.__registrationPaid), false);
  await paymentReview.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.getByText('Registration cancelled.',{exact:true}).waitFor();
  assert.equal(await page.evaluate(() => window.testPlayback.cancelled), 2);
  assert.equal(await page.evaluate(() => window.__registrationPaid), false);

  await page.locator('#lock-setup-name').click();
  await readButton.click();
  const invalidatedReview = await page.evaluate(() => {
    const dialog = document.querySelector('dialog[open][aria-labelledby="registration-payment-title"]');
    const utterance = window.testPlayback.spoken.at(-1);
    utterance.onboundary({ name: 'word', charIndex: 0 });
    window.testAccountChange();
    return {
      open: dialog.open,
      cancelled: window.testPlayback.cancelled,
      highlighted: CSS.highlights.has('nulladit-registration-word'),
      requestedPayment: Boolean(window.__registrationTransaction),
    };
  });
  assert.deepEqual(invalidatedReview, { open: false, cancelled: 3, highlighted: false, requestedPayment: false });
  await page.getByText('Wallet account changed. Sign in again.', { exact: true }).waitFor();
  assert.equal(await page.locator('#connect-and-authenticate').isDisabled(), true);
  await page.locator('#age-confirmation').check();
  await page.locator('#connect-and-authenticate').click();
  await page.getByRole('button',{name:'Register this wallet'}).click();
  await page.locator('#lock-setup-name').click();
  await readButton.click();
  await page.evaluate(() => window.testAccountChange(false));
  await page.getByText('Wallet changed or disconnected. Sign in again.', { exact: true }).waitFor({ timeout: 6000 });
  assert.equal(await paymentReview.count(), 0);
  assert.equal(await page.evaluate(() => window.testPlayback.cancelled), 4);
  assert.equal(await page.evaluate(() => Boolean(window.__registrationTransaction)), false);

  expireNextSetup = true;
  await page.locator('#age-confirmation').check();
  await page.locator('#connect-and-authenticate').click();
  await page.getByRole('button',{name:'Register this wallet'}).click();
  await page.locator('#lock-setup-name').click();
  await readButton.click();
  await paymentReview.getByRole('button',{name:'Continue to wallet'}).click();
  await page.getByText(/Registration transaction submitted/).waitFor();
  assert.equal(await page.locator('#lock-setup-name').count(), 0);
  assert.equal(await page.getByRole('link', { name: 'View ZKsync Era transaction' }).getAttribute('href'),
    'https://explorer.zksync.io/tx/0x'+'e'.repeat(64));
  assert.equal(await page.evaluate(() => window.testPlayback.cancelled), 5);
  const registrationTransaction=await page.evaluate(()=>({paid:window.__registrationPaid,transaction:window.__registrationTransaction}));
  assert.equal(registrationTransaction.paid,true);
  assert.equal(registrationTransaction.transaction.to.toLowerCase(),'0x18918563bf8876db7951321ee5ef7318d8685706');
  assert.equal(BigInt(registrationTransaction.transaction.value),feeWei);
  assert.equal(BigInt('0x' + registrationTransaction.transaction.data.slice(10, 74)), feeWei);
  assert.ok(registrationTransaction.transaction.data.startsWith('0xd66d6c10'));
  await page.evaluate(() => window.testSetReceiptStage('receipt-only'));
  await page.getByText(checkingRegistration, { exact: true }).waitFor();
  await page.getByText(/Your setup authorization expired/).waitFor();
  assert.equal(await page.locator('#lock-setup-name').count(), 0);
  await page.getByRole('button', { name: 'Add contacts', exact: true }).click();
  assert.equal(await page.locator('[data-tab=contacts]').getAttribute('aria-current'), 'page');
  await page.getByRole('heading', { name: 'Finish setting up Whitelist' }).waitFor();
  await page.locator('[data-tab=wallet]').click();
  await page.getByText(checkingRegistration, { exact: true }).waitFor();
  const signaturesBeforeReconnect = signed;
  const requestsBeforeReconnect = requests.length;
  await page.reload();
  await page.locator('#wallet-choice').selectOption(kind);
  await page.locator('#age-confirmation').check();
  wrongReceiptSigner = true;
  await page.locator('#connect-and-authenticate').click();
  await page.getByText('Signature belongs to a different wallet. Connect the wallet that paid and try again.', { exact: true }).waitFor();
  assert.equal(receiptSignatures, 1);
  assert.equal(await page.getByRole('link', { name: 'View ZKsync Era transaction' }).count(), 0);
  assert.equal(await page.locator('#lock-setup-name').count(), 0);
  wrongReceiptSigner = false;
  await page.locator('#connect-and-authenticate').click();
  await page.getByText(checkingRegistration, { exact: true }).waitFor();
  assert.equal(receiptSignatures, 2);
  assert.equal(signed, signaturesBeforeReconnect);
  assert.ok(!requests.slice(requestsBeforeReconnect).some(path => path.startsWith('/wallet/login')));
  await page.evaluate(() => window.testAccountChange());
  await page.getByText('Wallet account changed. Sign in again.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'View ZKsync Era transaction' }).count(), 0);
  await page.locator('#age-confirmation').check();
  await page.locator('#connect-and-authenticate').click();
  await page.getByText(checkingRegistration, { exact: true }).waitFor();
  const openSession = page.getByRole('button', { name: 'Use account', exact: true });
  assert.equal(await openSession.isDisabled(), true);
  assert.equal(await page.getByRole('link', { name: 'View ZKsync Era transaction' }).getAttribute('href'),
    'https://explorer.zksync.io/tx/0x'+'e'.repeat(64));
  if (kind === 'metamask') {
    await visitMetaMask();
    assert.ok(await page.getByText(checkingRegistration, { exact: true }).isVisible());
    assert.equal(await page.getByRole('link', { name: 'View ZKsync Era transaction' }).count(), 1);
  }
  await page.evaluate(() => window.testSetReceiptStage('included'));
  await page.getByText(/This gateway has not confirmed acceptance/).waitFor();
  assert.equal(await openSession.isDisabled(), true);
  earlyAccess = true;
  await page.getByText(eraReady, {exact: true}).waitFor();
  await page.getByRole('button', { name: 'Open message session', exact: true }).waitFor();
  const finishSetup = page.getByRole('button', { name: 'Finish account setup', exact: true });
  // A receipt cannot tell us whether another browser already finished.
  assert.equal(await finishSetup.count(), 0);
  const beforeCheck = requests.length;
  await page.locator('#connect-node').click();
  await finishSetup.waitFor();
  assert.deepEqual(requests.slice(beforeCheck).filter(p => /^\/(wallet|setup)\//.test(p)), ['/wallet/login/challenge']);
  assert.equal(await finishSetup.isEnabled(), true);
  assert.equal(signed, signaturesBeforeReconnect);
  assert.equal(await page.evaluate(() => window.testPaymentRequests), 1);
  await finishSetup.click();
  await page.locator('#lock-setup-name').waitFor();
  assert.equal(accepted, true);
  // A rollback removes both the transaction and the chain registration.
  const beforeRecovery = signed;
  await page.evaluate(() => window.testSetReceiptStage('pending'));
  await page.reload();
  await page.locator('#wallet-choice').selectOption(kind);
  await page.locator('#age-confirmation').check();
  await page.locator('#connect-and-authenticate').click();
  await page.locator('#resume-accepted').click();
  await page.getByRole('button', {name:'Use account', exact:true}).waitFor();
  assert.equal(signed, beforeRecovery + 1, 'one fresh setup signature after a reload');
  assert.equal(await page.locator('#registration-quote').count(), 0);
  assert.equal(await page.evaluate(() => window.testPaymentRequests), 1);
  await page.locator('#lock-setup-name').click();
  await page.getByRole('heading', { name: 'Account ready' }).waitFor();
  assert.equal(await page.locator('.auth-card').getByRole('button').count(), 1);
  await page.getByRole('button', { name: 'Add contacts' }).click();
  assert.equal(await page.locator('[data-tab=contacts]').getAttribute('aria-current'), 'page');
  await page.locator('[data-tab=messages]').click();
  await page.locator('.chat-panel').waitFor();
  assert.equal(await page.evaluate(() => window.testPaymentRequests), 1);
  assert.equal(await page.locator('#show-key, #contact-form').count(),0);
  await page.locator('[data-tab=contacts]').click();
  await page.getByText('My account and public key', {exact:true}).click();
  await page.locator('#show-key').click();
  await page.locator('.contact-panel p').filter({hasText:/^[A-Za-z0-9+/]{43}=$/}).waitFor();
  const key = await page.evaluate(async () => {
    const { generateIdentity, exportPublicKeys } = await import('/src/crypto.js');
    window.testRecipient = await generateIdentity();
    return (await exportPublicKeys(window.testRecipient)).encryption_public;
  });
  await page.setViewportSize({width:393,height:852});
  const friend = '0x' + 'b'.repeat(40);
  await page.locator('#add-contact-details > summary').click();
  const permanent = page.getByLabel('Their permanent account ID');
  const approve = page.getByRole('button', {name:'Approve contact'});
  await permanent.fill(friend);
  await permanent.press('Enter');
  assert.equal(await permanent.inputValue(),friend,'never truncate a wallet to an account ID');
  assert.match(await page.locator('#contact-status').textContent(), /NULLADIT ID/);
  await permanent.fill('test-recipient');
  await page.getByLabel('Their public encryption key').fill(key);
  await page.getByLabel('I verified this key independently').check();
  await page.getByText('Local wallet preferences',{exact:true}).click();
  const localWallet = page.getByLabel('Wallet to whitelist');
  const visibleResult = async selector => page.waitForFunction(s => {
    const box = document.querySelector(s)?.getBoundingClientRect();
    return box?.height > 0 && box.top >= 0 && box.bottom <= innerHeight;
  }, selector);
  await localWallet.fill(friend + 'a');
  await localWallet.press('Enter');
  assert.equal(await page.locator('[data-remove-wallet]').count(),0);
  await localWallet.fill(' ' + friend + ' ');
  await page.getByRole('button',{name:'Add wallet',exact:true}).click();
  await visibleResult('#wallet-save-status');
  assert.equal(await page.locator('[data-remove-wallet]').getAttribute('data-remove-wallet'),friend);
  await localWallet.fill(friend);
  await localWallet.press('Enter');
  assert.match(await page.locator('#wallet-save-status').innerText(),/already saved/);
  assert.equal(await localWallet.inputValue(),friend);
  assert.equal(approvalWrites,0);
  await approve.click();
  await page.getByText(/Could not confirm approval/).waitFor();
  await visibleResult('#contact-status');
  assert.equal(approvalWrites,1);
  assert.equal(approved,false);
  assert.equal(await localWallet.isVisible(),true);
  assert.equal(await page.getByLabel('Their permanent account ID').inputValue(),'test-recipient');
  assert.equal(await page.getByLabel('Their public encryption key').inputValue(),key);
  assert.equal(await page.getByLabel('I verified this key independently').isChecked(),true);
  await page.getByRole('button',{name:'Approve contact'}).click();
  await page.getByText('Approval accepted and saved on this device. Your contact must also approve you.',{exact:true}).waitFor();
  await visibleResult('#contact-status');
  assert.equal(approvalWrites,2);
  assert.equal(await permanent.inputValue(),'');
  assert.equal(await localWallet.inputValue(),friend);
  await page.setViewportSize(desktopViewport);
  await page.locator('.approved-contact').filter({hasText:'test-recipient'}).getByText('Awaiting their approval',{exact:true}).waitFor();
  assert.equal(await page.locator('.nickname-editor').count(), 0);
  returnedApproval = true;
  await page.locator('#refresh-approvals').click();
  await page.locator('.approved-contact').filter({hasText:'test-recipient'}).getByText('Mutually approved',{exact:true}).waitFor();
  const marker = 'TESTLOCALONLY';
  let nicknameSent = false;
  page.on('request', request => {
    if (JSON.stringify([request.url(), request.headers(), request.postData()]).includes(marker)) nicknameSent = true;
  });
  const nicknameInput = page.getByLabel('Private nickname for test-recipient');
  const beforeNickname = requests.length;
  await page.getByRole('button',{name:'Add nickname for test-recipient'}).click();
  await nicknameInput.fill(marker + ' <b>River</b>');
  await page.getByRole('button',{name:'Save nickname'}).click();
  assert.equal(await page.locator('[data-contact-name] bdi').textContent(), marker + ' <b>River</b>');
  assert.equal(await page.locator('[data-contact-name] b').count(), 0);
  await page.getByRole('button',{name:'Edit nickname for test-recipient'}).click();
  await nicknameInput.fill(marker + ' River 🍁');
  await nicknameInput.press('Enter');
  assert.equal(requests.length, beforeNickname);
  await page.locator('[data-tab=messages]').click();
  assert.equal(await page.locator('.chat-head bdi').textContent(), marker + ' River 🍁');
  assert.equal(await page.locator('.chat-head [data-chat-peer] small').textContent(), 'test-recipient');
  await page.getByLabel('Message (maximum 500 Unicode characters)',{exact:true}).fill('private smoke message');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await page.getByText('Gateway accepted ciphertext',{exact:true}).waitFor();
  assert.equal(receivedEnvelope.recipient, 'test-recipient');
  const decrypted = await page.evaluate(async envelope => {
    const { decryptMessage } = await import('/src/crypto.js');
    return decryptMessage(window.testRecipient.encryption.privateKey, envelope);
  }, receivedEnvelope);
  assert.ok(decrypted.includes('private smoke message') && !decrypted.includes(marker));
  await page.locator('#refresh-inbox').click();
  await page.getByText('Inbox refreshed',{exact:true}).waitFor();
  assert.equal(approved,true);assert.equal(sent,1);assert.equal(signed,6);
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
  assert.equal(await page.locator('#connect-and-authenticate').isDisabled(), true);
  await page.locator('#age-confirmation').check();
  await page.locator('#connect-and-authenticate').click();
  await page.locator('.chat-panel').waitFor();
  assert.equal(signed,7,'connecting a registered wallet immediately requests its challenge signature');
  assert.deepEqual(requests.slice(beforeReturn).filter(p=>p.startsWith('/wallet/')||p.startsWith('/setup/')),['/wallet/login/challenge','/wallet/login']);
  assert.deepEqual(await readDeviceKey(),original);
  await page.locator('.chat-body .bubble').filter({hasText:'private smoke message'}).waitFor();
  assert.equal(await page.locator('.mine .message-encryption').first().getAttribute('data-emoji'), '🛡️');
  assert.equal(await page.locator('.chat-head bdi').textContent(), marker + ' River 🍁');
  assert.equal(await page.locator('#withdraw-contact, #contact-form, #show-key').count(),0);
  await page.getByText('Network session active',{exact:true}).waitFor();
  const beforeApprovalRead = approvalReads;
  throttleApprovalRead = true;
  await page.locator('[data-tab=contacts]').click();
  const throttleNotice = page.getByText('Contact approvals are rate-limited. Wait before refreshing.', {exact:true});
  await throttleNotice.waitFor();
  assert.equal(await page.locator('.contact-panel strong').textContent(), original.identity);
  await page.getByText('My account and public key', {exact:true}).click();
  await page.locator('#show-key').click();
  await page.getByText(original.key,{exact:true}).waitFor();
  await page.locator('#refresh-approvals').click();
  assert.equal(approvalReads, beforeApprovalRead + 1);
  assert.equal(await page.locator('#withdraw-contact').count(),1,'approved contact restored after reload');
  await page.locator('[data-tab=wallet]').evaluate(button => button.click());
  await page.getByText(/Era block 4660|NULL22 contract identity could not be verified/).first().waitFor();
  assert.equal(sent,1,'restoring history must not resubmit');
  assert.equal(signed,7,'one login challenge signature is added on return');
  await page.locator('[data-tab=contacts]').evaluate(button => button.click());
  await throttleNotice.waitFor();
  assert.equal(approvalReads, beforeApprovalRead + 1, 'returning to Contacts must not retry during cooldown');
  page.once('dialog', dialog => dialog.accept());
  await page.getByText('Saved keys and withdrawal', {exact:true}).click();
  await page.locator('#withdraw-contact').click();
  await page.getByText('Approval withdrawn',{exact:true}).waitFor();
  assert.equal(approved,false);
  assert.equal(nicknameSent, false);
  assert.equal(await page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('nulladit:nickname:'))), false);
  if (kind === 'metamask') {
    await page.evaluate(() => {
      window.testTemporaryWalletReadFailure = true;
      window.testReannounceAccount();
      document.documentElement.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse', relatedTarget: null }));
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('offline'));
    });
    await page.getByText('Network session active', { exact: true }).waitFor();
    const readsOnReconnect = await page.evaluate(() => {
      window.testTemporaryWalletReadFailure = false;
      const before = window.testAccountReads;
      window.dispatchEvent(new Event('online'));
      return window.testAccountReads - before;
    });
    assert.ok(readsOnReconnect > 0, 'reconnecting checks the current wallet');
    await page.getByText('Network session active', { exact: true }).waitFor();
  }
  // A different tab may have finished setup while this profile retained its receipt.
  await page.evaluate(address => {
    const registrar = '0x18918563bf8876db7951321ee5ef7318d8685706';
    localStorage.setItem(['nulladit-registration', 324, registrar, address.toLowerCase()].join(':'), '0x'+'e'.repeat(64));
    window.testSetReceiptStage('included');
  }, wallet.address);
  await page.reload();
  await page.locator('#wallet-choice').selectOption(kind);
  await page.locator('#age-confirmation').check();
  await page.locator('#connect-and-authenticate').click();
  await page.getByText(eraReady, {exact: true}).waitFor();
  const beforeReceiptLogin = requests.length;
  assert.equal(await finishSetup.count(), 0);
  await page.getByRole('button', {name: 'Open message session', exact: true}).click();
  await page.locator('.chat-panel').waitFor();
  assert.deepEqual(await readDeviceKey(), original);
  assert.equal(await page.evaluate(() => window.testPaymentRequests), 1);
  assert.deepEqual(requests.slice(beforeReceiptLogin).filter(path => path.startsWith('/setup/') || path.startsWith('/wallet/')),
    ['/wallet/login/challenge', '/wallet/login']);
  await page.evaluate(()=>window.testAccountChange(false));
  await page.locator('#connect-and-authenticate').waitFor();
  assert.deepEqual(errors,[]);
  console.log(`Browser wallet (${kind}, ${feeExempt ? 'fee-exempt' : 'paid'}) signatures, registration state, tabs, fail-closed balances, setup, encrypted send, inbox, health, withdrawal and account invalidation passed`);
}catch(error){console.error('Smoke test failure:',error);try{console.error('UI state:',await page.locator('body').innerText({timeout:3000}));}catch(stateError){console.error('UI state unavailable:',stateError.message);}console.error('Requests:',requests);console.error('Page errors:',errors);throw error;}finally{await browser.close();}

