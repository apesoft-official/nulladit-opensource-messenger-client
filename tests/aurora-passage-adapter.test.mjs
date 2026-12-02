import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AURORA_PASSAGE_REVIEW_PROFILE,
  AuroraPassageReviewClient,
  createAuroraPassageReviewAdapter,
} from '../src/aurora-passage-adapter.js';

const gate = overrides => ({
  enabled: true,
  ...AURORA_PASSAGE_REVIEW_PROFILE,
  signingAuthorized: false,
  productionAuthorized: false,
  ...overrides,
});

test('ordinary clients keep the passage path disabled', async () => {
  const { NulladitClient } = await import('../src/api.js');
  const client = new NulladitClient('https://node.invalid', 'alice', {});
  assert.equal(client.sendHistoryTransfer, undefined);
  assert.equal(client.receiveHistoryTransfer, undefined);
  assert.throws(
    () => new AuroraPassageReviewClient(
      'https://node.invalid', 'alice', {}, null, null, null,
    ),
    /review adapter is disabled/,
  );
});

test('release gate fails closed for production, signing and stale revisions', () => {
  const implementation = {
    sendHistory: async () => ({}),
    receiveHistory: async () => ({}),
  };
  for (const invalid of [
    gate({ enabled: false }),
    gate({ productionAuthorized: true }),
    gate({ signingAuthorized: true }),
    gate({ sourceRevision: '0'.repeat(40) }),
    gate({ mode: 'production' }),
  ]) {
    assert.throws(
      () => createAuroraPassageReviewAdapter(invalid, implementation),
      /release gate is not review-ready/,
    );
  }
  assert.throws(
    () => createAuroraPassageReviewAdapter(
      { ...gate(), unexpected: true },
      implementation,
    ),
    /Invalid Aurora Passage release gate/,
  );
});

test('explicitly gated cross-device entry points invoke the review adapter', async () => {
  const calls = [];
  const adapter = createAuroraPassageReviewAdapter(gate(), {
    async sendHistory(request) {
      calls.push(['send', request]);
      return { accepted: true, manifest: request.manifest };
    },
    async receiveHistory(request) {
      calls.push(['receive', request]);
      return { accepted: true, messages: request.messages };
    },
  });
  const client = new AuroraPassageReviewClient(
    'https://node.invalid', 'alice', {}, null, null, adapter,
  );
  const sent = await client.sendHistoryTransfer({ manifest: 'approved' });
  const received = await client.receiveHistoryTransfer({ messages: ['ciphertext'] });
  assert.deepEqual(sent, { accepted: true, manifest: 'approved' });
  assert.deepEqual(received, { accepted: true, messages: ['ciphertext'] });
  assert.deepEqual(calls, [
    ['send', { manifest: 'approved' }],
    ['receive', { messages: ['ciphertext'] }],
  ]);
});

test('adapter rejects malformed requests and incomplete implementations', async () => {
  assert.throws(
    () => createAuroraPassageReviewAdapter(gate(), {}),
    /review implementation required/,
  );
  const adapter = createAuroraPassageReviewAdapter(gate(), {
    sendHistory: async request => request,
    receiveHistory: async request => request,
  });
  await assert.rejects(adapter.sendHistory([]), /Invalid Aurora Passage request/);
  await assert.rejects(adapter.receiveHistory(null), /Invalid Aurora Passage request/);
});
