import test from 'node:test';
import assert from 'node:assert/strict';
import {registerOnEra, registrationReceiptStatus} from '../src/registration-payment.js';
const wallet = '0x'+'1'.repeat(40), registrar='0x18918563bf8876db7951321ee5ef7318d8685706';
const encode=n=>'0x'+BigInt(n).toString(16).padStart(64,'0');
const hash = '0x' + 'a'.repeat(64);

test('name signing discards stale wallet results and does not reopen a stale prompt', async () => {
  globalThis.window = {};
  const { signOnEra } = await import('../src/session-auth.js');
  for (const denied of [false, true]) {
    const attempt = new AbortController();
    const requests = [];
    const provider = { isMetaMask: true, async request({ method }) {
      requests.push(method);
      if (method === 'eth_chainId') return '0x144';
      if (method === 'eth_accounts') return [wallet];
      assert.equal(method, 'personal_sign');
      attempt.abort();
      if (denied) throw Object.assign(Error('Unauthorized'), { code: 4100 });
      return 'stale-signature';
    } };
    await assert.rejects(signOnEra(provider, wallet, 'name offer', undefined, attempt.signal), { name: 'AbortError' });
    assert.deepEqual(requests, ['eth_chainId', 'eth_accounts', 'personal_sign']);
  }
});
for(const exempt of [false,true]) test('registration and retry, exemption '+exempt, async()=>{
  const storage=new Map();
  globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  let sends=0,finalized=false;
  const controller = new AbortController();
  let invalidateBeforePayment = false;
  const provider={request:async({method,params})=>{
    if(method==='eth_getCode') return '0x6000';
    if(method==='eth_accounts') return [wallet];
    if(method==='eth_chainId') return '0x144';
    if(method==='eth_getTransactionReceipt') return null;
    if(method==='eth_sendTransaction'){
      assert.equal(params[0].to,registrar);
      assert.equal(BigInt(params[0].value),exempt?0n:500n);
      sends++;return '0x'+'a'.repeat(64);
    }
    assert.equal(method,'eth_call');
    if (invalidateBeforePayment && params[0].data === '0x7ce91411') controller.abort();
    if (!finalized && params[1] === 'finalized') return '0x';
    const values={'0x7ce91411':'0xdebbc5932516c6fc083b2f2b8aad823402f148b5','0x61d027b3':'0x36d65a0c504ff318be9ee6c04531d2ebc8217906','0x4ce27318':10,'0x38463969':Number(finalized),'0x398daa85':Number(exempt),'0x5b9d2b61':500};
    return encode(values[params[0].data.slice(0,10)]);
  }};
  await assert.rejects(registerOnEra(provider, wallet, () => {
    invalidateBeforePayment = true;
    return true;
  }, controller.signal), { name: 'AbortError' });
  assert.equal(sends, 0);
  assert.equal(storage.size, 0);
  invalidateBeforePayment = false;

  let quote; const start=()=>registerOnEra(provider,wallet,value=>{quote=value;return true;});
  assert.deepEqual(await start(), { hash });
  assert.equal(quote.registrar,registrar);assert.equal(quote.treasury,'0x36d65a0c504ff318be9ee6c04531d2ebc8217906');
  assert.equal(quote.usd,exempt?'US$0.00 · fee-exempt':'US$10.00');
  assert.deepEqual(await start(), { hash });
  finalized=true;await start();assert.equal(sends,1);
});

test('registration receipt requires a matching transaction and finalized registration', async () => {
  let receipt = null;
  let finalizedBlock = '0x10';
  let registryReady = false;
  const provider = { request: async ({ method, params }) => {
    if (method === 'eth_chainId') return '0x144';
    if (method === 'eth_getTransactionReceipt') return receipt;
    if (method === 'eth_getBlockByNumber') return { number: finalizedBlock };
    assert.equal(method, 'eth_call');
    assert.equal(params[0].to, registrar);
    assert.equal(params[1], finalizedBlock);
    return encode(Number(registryReady));
  } };
  const read = () => registrationReceiptStatus(provider, wallet, hash);
  assert.equal(await read(), 'pending');
  receipt = { transactionHash: hash, from: wallet, to: registrar, status: '0x1', blockNumber: '0x11' };
  assert.equal(await read(), 'included');
  finalizedBlock = '0x12';
  await assert.rejects(read(), /Finalized registration record unavailable/);
  registryReady = true;
  assert.equal(await read(), 'confirmed');
  receipt.status = '0x0';
  assert.equal(await read(), 'failed');
  receipt.to = wallet;
  await assert.rejects(read(), /receipt could not be verified/);
});

test('successful Era receipt updates the page before the finality check responds', async () => {
  const receipt = { transactionHash: hash, from: wallet, to: registrar, status: '0x1', blockNumber: '0x11' };
  let finishFinality;
  const finality = new Promise(resolve => { finishFinality = resolve; });
  let finalityStarted;
  const started = new Promise(resolve => { finalityStarted = resolve; });
  const provider = { request: async ({ method }) => {
    if (method === 'eth_chainId') return '0x144';
    if (method === 'eth_getTransactionReceipt') return receipt;
    assert.equal(method, 'eth_getBlockByNumber');
    finalityStarted();
    return finality;
  } };
  let included = 0;
  const read = registrationReceiptStatus(provider, wallet, hash, { onIncluded: () => { included++; } });
  await started;
  assert.equal(included, 1);
  finishFinality({ number: '0x10' });
  assert.equal(await read, 'included');

  receipt.status = '0x0';
  assert.equal(await registrationReceiptStatus(provider, wallet, hash, { onIncluded: () => { included++; } }), 'pending');
  assert.equal(included, 1);
});
