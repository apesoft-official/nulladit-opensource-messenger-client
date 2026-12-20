import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const src = await readFile(new URL('../src/console.js', import.meta.url), 'utf8');
const snippet = src.slice(src.indexOf('async function validateSessionWallet('),
  src.indexOf('function scheduleWalletContextCheck('));
const address = '0x' + 'a'.repeat(40);
const other = '0x' + 'b'.repeat(40);
const fault = code => Object.assign(Error('Wallet read failed'), {code});
const tick = () => new Promise(resolve => setImmediate(resolve));

function check(session) {
  const reads = {eth_accounts: Promise.withResolvers(), eth_chainId: Promise.withResolvers()};
  const walletProvider = {selectedAddress: address, request: ({method}) => reads[method].promise};
  const state = {session, wallet: address, sessionWallet: address, walletKind: 'metamask', walletProvider};
  let ended = 0;
  const context = {state, authGeneration: 1, clearSession() {
    ended++;
    context.authGeneration++;
    state.walletProvider = null;
  }};
  const result = vm.runInNewContext(snippet + '\nvalidateSessionWallet(state.session, {passive: true})', context);
  return {...reads, result, context, ended: () => ended};
}

for (const token of [null, 'fixture']) {
  const phase = token ? 'active' : 'setup';
  for (const [label, method, finish] of [
    ['chain switch', 'eth_chainId', read => read.resolve('0x1')],
    ['chain disconnect', 'eth_chainId', read => read.reject(fault(4901))],
    ['account switch', 'eth_accounts', read => read.resolve([other, address])],
    ['permission revoked', 'eth_accounts', read => read.reject(fault(4100))],
    ['empty accounts', 'eth_accounts', read => read.resolve([])],
    ['disconnected', 'eth_accounts', read => read.reject(fault(4900))],
  ]) {
    test(phase + ' ends on ' + label + ' despite another busy read', async () => {
      const c = check(token);
      c[method === 'eth_accounts' ? 'eth_chainId' : 'eth_accounts'].reject(fault(-32002));
      assert.equal(await c.result, false);
      assert.equal(c.ended(), 0);
      finish(c[method]);
      await tick();
      assert.equal(c.ended(), 1);
    });
  }
  test(phase + ' ignores late evidence from a previous selection', async () => {
    const c = check(token);
    c.eth_accounts.reject(fault(-32002));
    assert.equal(await c.result, false);
    c.context.authGeneration++;
    c.eth_chainId.resolve('0x1');
    await tick();
    assert.equal(c.ended(), 0);
  });
  test(phase + ' keeps a valid selection but refuses action during a busy read', async () => {
    const c = check(token);
    c.eth_chainId.resolve('0x144');
    c.eth_accounts.reject(fault(-32000));
    assert.equal(await c.result, false);
    assert.equal(c.ended(), 0);
  });
  test(phase + ' invalidates once even if both reads end access', async () => {
    const c = check(token);
    c.eth_accounts.resolve([]);
    c.eth_chainId.reject(fault(4901));
    assert.equal(await c.result, false);
    await tick();
    assert.equal(c.ended(), 1);
  });
}
