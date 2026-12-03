import assert from 'node:assert/strict';
import test from 'node:test';
import {readAuroraGovernance} from '../src/aurora-governance.js';

const source = '86c2c5b4afb7639d17496a785e7f7f3617664bfb87cd6cc9aa699a0ffd6a5719';
const artifact = '2711aa260573155c508cf3f103d6ee81d8002a26f34e010249b7598d2926a6f1';
const manifest = '9177c993c8cc8823c6c57b05d6140150c09a4a2e79d52c4d27cb52ff4b964b97';
const action = 'd33ddf58c0df94fdb2523ec5fd03260147b84026b0c92f71596a92b97442e4ab';
const election = '88d086c32e44044fbab3db2a4935adf6d2500881';
const opening = 1_796_276_619;
const close = opening + 30 * 86400;
const executable = close + 7 * 86400;
const hex = n => '0x' + n.toString(16);
const words = (...values) => '0x' + values.map(x => x.toString(16).padStart(64, '0')).join('');

function read({ now = opening, total = 2, approved = true, record = false,
  validRecord = true, wrongChain = false, resultAction = action, effectiveAt = executable } = {}) {
  return readAuroraGovernance(new AbortController().signal, async (method, params) => {
    if (method === 'eth_chainId') return wrongChain ? '0x1' : '0x144';
    if (method === 'eth_getBlockByNumber') return { number: '0x42', timestamp: hex(now) };
    assert.equal(method, 'eth_call');
    const [{data}, tag] = params;
    assert.equal(tag, data.startsWith('0x4704bfa5') ? 'finalized' : '0x42');
    switch (data.slice(0, 10)) {
      case '0x4b1d3ede': return words(election);
      case '0x118caf9b': return words(action);
      case '0x997d2830': return words(total);
      case '0xa005ec7a': return words(data.endsWith('1') ? action : 99, 41, 42, 43, close, 0, ...Array(9).fill(1));
      case '0xb1610d7e': return words(30 * 86400);
      case '0x37f135d7': return words(7 * 86400);
      case '0x3c594059': return words(Number(approved), approved ? effectiveAt : 0, resultAction);
      case '0x4704bfa5': return record ? words(source, artifact, validRecord ? manifest : 99, executable, 0) : words(0, 0, 0, 0, 0);
      case '0xf34018c5': return words(Number(record));
      default: throw Error('Unexpected RPC call');
    }
  });
}

test('uses the matching election and exact chain times at all phase boundaries', async () => {
  assert.equal((await read({ total: 0 })).phase, 'unopened');
  assert.deepEqual(await read(), {chainTime: opening, block: '66', election: '1', opened: opening, closes: close, phase: 'voting'});
  assert.equal((await read({ now: close - 1 })).phase, 'voting');
  assert.equal((await read({ now: close })).phase, 'waiting');
  assert.equal((await read({ now: executable - 1 })).phase, 'waiting');
  assert.equal((await read({ now: executable })).phase, 'awaiting-record');
  assert.equal((await read({ now: executable, record: true })).phase, 'recorded');
  assert.equal((await read({ now: executable, record: true, validRecord: false })).phase, 'awaiting-record');
  assert.equal((await read({ now: close, approved: false })).phase, 'not-approved');
});

test('rejects unexpected chains, results and execution timestamps', async () => {
  await assert.rejects(read({ wrongChain: true }), /Unexpected chain/);
  await assert.rejects(read({ now: close, resultAction: 'a'.repeat(64) }), /Unexpected result/);
  await assert.rejects(read({ now: close, effectiveAt: executable - 1 }), /Unexpected execution time/);
});
