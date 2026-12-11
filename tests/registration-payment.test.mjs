import test from 'node:test';
import assert from 'node:assert/strict';
import {registerOnEra, registrationReceiptStatus} from '../src/registration-payment.js';
const wallet = '0x'+'1'.repeat(40), registrar='0x18918563bf8876db7951321ee5ef7318d8685706';
const encode=n=>'0x'+BigInt(n).toString(16).padStart(64,'0');
const hash = '0x' + 'a'.repeat(64);
for(const exempt of [false,true]) test('registration and retry, exemption '+exempt, async()=>{
  const storage=new Map();
  globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  let sends=0,recorded=false;
  const controller = new AbortController();
  let invalidateBeforePayment = false;
  let activeWallet = wallet;
  let activeChain = '0x144';
  let resultHash = hash;
  let rejectPayment = false;
  const provider={request:async({method,params})=>{
    if(method==='eth_getCode') return '0x6000';
    if(method==='eth_accounts') return [activeWallet];
    if(method==='eth_chainId') return activeChain;
    if(method==='eth_getTransactionReceipt') return null;
    if(method==='eth_sendTransaction'){
      assert.equal(params[0].to,registrar);
      assert.equal(BigInt(params[0].value),exempt?0n:500n);
      sends++;
      if (rejectPayment) throw Object.assign(new Error('Payment rejected'), { code: 4001 });
      return resultHash;
    }
    assert.equal(method,'eth_call');
    if (invalidateBeforePayment && params[0].data === '0x7ce91411') controller.abort();
    assert.equal(params[1], 'latest');
    const values={'0x7ce91411':'0xdebbc5932516c6fc083b2f2b8aad823402f148b5','0x61d027b3':'0x36d65a0c504ff318be9ee6c04531d2ebc8217906','0x4ce27318':10,'0x38463969':Number(recorded),'0x398daa85':Number(exempt),'0x5b9d2b61':500};
    return encode(values[params[0].data.slice(0,10)]);
  }};
  await assert.rejects(registerOnEra(provider, wallet, () => {
    invalidateBeforePayment = true;
    return true;
  }, controller.signal), { name: 'AbortError' });
  assert.equal(sends, 0);
  assert.equal(storage.size, 0);
  invalidateBeforePayment = false;
  const noQuote = () => assert.fail('A previously accepted wallet must skip payment');
  await registerOnEra(provider, wallet, noQuote, undefined, async () => true);
  await assert.rejects(registerOnEra(provider, wallet, noQuote, undefined,
    async () => { throw Error('Unavailable'); }), /Unavailable/);
  let checks = 0;
  await registerOnEra(provider, wallet, () => true, undefined, async () => ++checks === 2);
  assert.equal(checks, 2);
  assert.equal(sends, 0);

  await assert.rejects(registerOnEra(provider, wallet, () => false), /Registration cancelled/);
  await assert.rejects(registerOnEra(provider, wallet, () => {
    activeWallet = '0x' + '2'.repeat(40);
    return true;
  }), /Wallet or network changed/);
  activeWallet = wallet;
  await assert.rejects(registerOnEra(provider, wallet, () => {
    activeChain = '0x1';
    return true;
  }), /Wallet or network changed/);
  activeChain = '0x144';
  assert.equal(sends, 0);
  assert.equal(storage.size, 0);

  rejectPayment = true;
  await assert.rejects(registerOnEra(provider, wallet, () => true), { code: 4001 });
  rejectPayment = false;
  resultHash = 'invalid';
  await assert.rejects(registerOnEra(provider, wallet, () => true), /valid registration transaction hash/);
  assert.equal(storage.size, 0);
  resultHash = hash;
  sends = 0;
  assert.equal(await registerOnEra(provider, wallet, () => {
    recorded = true;
    return true;
  }), undefined);
  assert.equal(sends, 0, 'a registration included while the quote was open is not paid again');
  recorded = false;

  let quote; const start=()=>registerOnEra(provider,wallet,value=>{quote=value;return true;});
  assert.deepEqual(await start(), { hash });
  assert.equal(quote.registrar,registrar);assert.equal(quote.treasury,'0x36d65a0c504ff318be9ee6c04531d2ebc8217906');
  assert.equal(quote.usd,exempt?'US$0.00 · fee-exempt':'US$10.00');
  assert.deepEqual(await start(), { hash });
  recorded=true;
  assert.equal(await start(), undefined);
  storage.clear();
  assert.equal(await start(), undefined);
  assert.equal(sends,1, 'no second payment with or without saved receipt');
});

test('matching receipt plus latest registration opens setup before finality', async () => {
  let receipt = null;
  let finalizedBlock = '0x10';
  let registryReady = false;
  let finalityChecks = 0;
  const provider = { request: async ({ method, params }) => {
    if (method === 'eth_chainId') return '0x144';
    if (method === 'eth_getTransactionReceipt') return receipt;
    if (method === 'eth_getBlockByNumber') { finalityChecks++; return { number: finalizedBlock }; }
    assert.equal(method, 'eth_call');
    assert.equal(params[0].to, registrar);
    assert.equal(params[1], 'latest');
    assert.equal(params[0].data, '0x38463969' + wallet.slice(2).padStart(64, '0'));
    return encode(Number(registryReady));
  } };
  const read = () => registrationReceiptStatus(provider, wallet, hash);
  assert.equal(await read(), 'pending');
  receipt = { transactionHash: hash, from: wallet, to: registrar, status: '0x1', blockNumber: '0x11' };
  assert.equal(await read(), 'included');
  registryReady = true;
  assert.equal(await read(), 'confirmed');
  assert.equal(finalityChecks, 0);
  registryReady = false;
  assert.equal(await read(), 'included');
  receipt.status = '0x0';
  assert.equal(await read(), 'pending');
  finalizedBlock = '0x12';
  assert.equal(await read(), 'failed');
  for (const [field, value] of [
    ['to', wallet], ['from', registrar], ['transactionHash', '0x' + 'b'.repeat(64)],
    ['blockNumber', 'invalid'], ['status', '0x2'],
  ]) {
    const original = receipt[field];
    receipt[field] = value;
    await assert.rejects(read(), /receipt could not be verified/);
    receipt[field] = original;
  }
});
