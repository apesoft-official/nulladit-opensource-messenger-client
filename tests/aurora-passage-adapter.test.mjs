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

const request = (role, overrides = {}) => {
  const freshnessChallenge = {
    version: 1,
    nonce: 'f'.repeat(64),
    issuedAt: 1900000000,
    expiresAt: 1900000090,
    passage: 'b'.repeat(32),
    head: '1'.repeat(64),
    epochId: 'e'.repeat(64),
    checkpoint: 0,
    sourceDevice: 'c'.repeat(32),
    recipientDevice: 'd'.repeat(32),
  };
  return {
    protocol: AURORA_PASSAGE_REVIEW_PROFILE.protocol,
    manifestDigest: 'a'.repeat(64),
    freshnessDigest: '2'.repeat(64),
    archiveHead: freshnessChallenge.head,
    sessionId: freshnessChallenge.passage,
    sourceDevice: freshnessChallenge.sourceDevice,
    recipientDevice: freshnessChallenge.recipientDevice,
    direction: 'source-to-recipient',
    epoch: 19,
    slots: 64,
    innerFrameBytes: 4097,
    outerFrameBytes: 4113,
    expiresAt: freshnessChallenge.expiresAt,
    stateObservedAt: freshnessChallenge.issuedAt,
    freshnessChallenge,
    deviceApprovals: {
      source: {
        role: 'source',
        manifestDigest: 'a'.repeat(64),
        challenge: { ...freshnessChallenge },
        signature: new Uint8Array(64),
      },
      recipient: {
        role: 'recipient',
        manifestDigest: 'a'.repeat(64),
        challenge: { ...freshnessChallenge },
        signature: new Uint8Array(64),
      },
    },
    hybridConfirmation: {
      sourceIdentity: freshnessChallenge.sourceDevice,
      recipientIdentity: freshnessChallenge.recipientDevice,
      challenge: { ...freshnessChallenge },
      contextDigest: '3'.repeat(64),
      sourceConfirmation: new Uint8Array(32),
      recipientConfirmation: new Uint8Array(32),
    },
    outerEnvelope: {
      suite: 'NULLADIT-AURORA-PASSAGE-AES-256-GCM-V1',
      version: 1,
      role,
      confirmed: true,
    },
    durableEpoch: {
      controller: 'nulladit-durable-epoch-v1',
      checkpoint: {
        id: freshnessChallenge.epochId,
        next: freshnessChallenge.checkpoint,
        slots: 64,
        expiresAt: freshnessChallenge.expiresAt,
      },
      resume: false,
      serializedReservations: true,
      consumeReservationOnFailure: true,
      tombstoneRequired: true,
    },
    payload: { marker: role },
    ...overrides,
  };
};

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

test('confirmed outer-envelope entry points invoke only the injected adapter', async () => {
  const calls = [];
  const adapter = createAuroraPassageReviewAdapter(gate(), {
    async sendHistory(value) {
      calls.push(['send', value]);
      return { accepted: true, marker: value.payload.marker };
    },
    async receiveHistory(value) {
      calls.push(['receive', value]);
      return { accepted: true, marker: value.payload.marker };
    },
  });
  const client = new AuroraPassageReviewClient(
    'https://node.invalid', 'alice', {}, null, null, adapter,
  );
  const sendRequest = request('source');
  const receiveRequest = request('recipient');
  assert.deepEqual(await client.sendHistoryTransfer(sendRequest),
    { accepted: true, marker: 'source' });
  assert.deepEqual(await client.receiveHistoryTransfer(receiveRequest),
    { accepted: true, marker: 'recipient' });
  assert.deepEqual(calls, [['send', sendRequest], ['receive', receiveRequest]]);
});

test('hybrid confirmation and exact outer envelope fail closed', async () => {
  const adapter = createAuroraPassageReviewAdapter(gate(), {
    sendHistory: async value => value,
    receiveHistory: async value => value,
  });
  for (const invalid of [
    request('source', { hybridConfirmation: null }),
    request('source', { outerFrameBytes: 4097 }),
    request('source', { slots: 63 }),
    request('source', { direction: 'recipient-to-source' }),
    request('source', { unexpected: true }),
    request('source', {
      outerEnvelope: {
        suite: 'NULLADIT-AURORA-PASSAGE-AES-256-GCM-V1',
        version: 1,
        role: 'source',
        confirmed: false,
      },
    }),
  ]) {
    await assert.rejects(adapter.sendHistory(invalid), /Invalid Aurora/);
  }
  await assert.rejects(
    adapter.receiveHistory(request('source')),
    /Invalid Aurora Passage request/,
  );
});

test('full freshness challenge binds both approvals and hybrid confirmation', async () => {
  const adapter = createAuroraPassageReviewAdapter(gate(), {
    sendHistory: async value => value,
    receiveHistory: async value => value,
  });
  const base = request('source');
  const substituted = { ...base.freshnessChallenge, nonce: '9'.repeat(64) };
  for (const invalid of [
    { freshnessChallenge: substituted },
    { deviceApprovals: {
      ...base.deviceApprovals,
      source: { ...base.deviceApprovals.source, challenge: substituted },
    } },
    { deviceApprovals: {
      ...base.deviceApprovals,
      recipient: { ...base.deviceApprovals.recipient, challenge: substituted },
    } },
    { hybridConfirmation: {
      ...base.hybridConfirmation,
      challenge: substituted,
    } },
    { deviceApprovals: {
      ...base.deviceApprovals,
      source: { ...base.deviceApprovals.source, signature: new Uint8Array(63) },
    } },
    { hybridConfirmation: {
      ...base.hybridConfirmation,
      sourceConfirmation: new Uint8Array(31),
    } },
  ]) {
    await assert.rejects(
      adapter.sendHistory(request('source', invalid)),
      /Invalid Aurora/,
    );
  }
});

test('durable epoch, checkpoint and concurrency requirements fail closed', async () => {
  const adapter = createAuroraPassageReviewAdapter(gate(), {
    sendHistory: async value => value,
    receiveHistory: async value => value,
  });
  for (const durableEpoch of [
    null,
    { ...request('source').durableEpoch, serializedReservations: false },
    { ...request('source').durableEpoch, consumeReservationOnFailure: false },
    { ...request('source').durableEpoch, tombstoneRequired: false },
    { ...request('source').durableEpoch, checkpoint: {
      ...request('source').durableEpoch.checkpoint, next: 65,
    } },
    { ...request('source').durableEpoch, checkpoint: {
      ...request('source').durableEpoch.checkpoint, expiresAt: 1900000091,
    } },
  ]) {
    await assert.rejects(
      adapter.sendHistory(request('source', { durableEpoch })),
      /Invalid Aurora/,
    );
  }
});

test('adapter rejects malformed requests and incomplete implementations', async () => {
  assert.throws(
    () => createAuroraPassageReviewAdapter(gate(), {}),
    /review implementation required/,
  );
  const adapter = createAuroraPassageReviewAdapter(gate(), {
    sendHistory: async value => value,
    receiveHistory: async value => value,
  });
  await assert.rejects(adapter.sendHistory([]), /Invalid Aurora Passage request/);
  await assert.rejects(adapter.receiveHistory(null), /Invalid Aurora Passage request/);
});
