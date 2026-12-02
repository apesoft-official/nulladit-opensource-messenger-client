import test from 'node:test';
import assert from 'node:assert/strict';

const peers = new Set();
const postedMessages = [];

class TestBroadcastChannel {
  constructor(name) {
    this.name = name;
    this.listeners = new Set();
    peers.add(this);
  }

  addEventListener(type, listener) {
    if (type === 'message') this.listeners.add(listener);
  }

  removeEventListener(type, listener) {
    if (type === 'message') this.listeners.delete(listener);
  }

  postMessage(data) {
    postedMessages.push(data);
    for (const peer of peers) {
      if (peer === this || peer.name !== this.name) continue;
      queueMicrotask(() => {
        for (const listener of peer.listeners) listener({ data });
      });
    }
  }
}

globalThis.BroadcastChannel = TestBroadcastChannel;

test('wallet context invalidation reaches every subscribed same-origin tab without wallet data', async () => {
  const first = await import('../src/wallet-context.js?tab=first');
  const second = await import('../src/wallet-context.js?tab=second');
  let firstCount = 0;
  let secondCount = 0;
  const stopFirst = first.subscribeWalletContextInvalidation(() => { firstCount++; });
  const stopSecond = second.subscribeWalletContextInvalidation(() => { secondCount++; });

  assert.equal(first.publishWalletContextInvalidation(), true);
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(firstCount, 0, 'the sender does not receive its own invalidation');
  assert.equal(secondCount, 1, 'other open tabs receive the invalidation');
  assert.deepEqual(postedMessages, [{ type: 'wallet-context-invalidated' }],
    'invalidation carries no wallet address, session, name, or key');
  stopFirst();
  stopSecond();
});
