import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64DecodedLength,
  openHistoryRecovery,
  sealHistoryRecovery
} from '../src/history-recovery.js';

function encodedBytes(length) {
  return btoa(String.fromCharCode(...new Uint8Array(length)));
}

const account = 'owner';
const recoverySecret = 'correct horse battery staple';
const messages = [
  { peer: 'friend', mine: false, text: 'received on the first browser', sequence: 3 },
  { peer: 'friend', mine: true, text: 'sent on the first browser', sequence: 4 }
];

test('clean browser opens only the authenticated encrypted history', async () => {
  const packageValue = await sealHistoryRecovery({
    account, revision: 7, messages, recoverySecret
  });
  const serialized = JSON.stringify(packageValue);
  assert.doesNotMatch(serialized, /received on the first browser/);
  assert.doesNotMatch(serialized, /sent on the first browser/);
  assert.deepEqual(await openHistoryRecovery(packageValue, {
    account, recoverySecret, minimumRevision: 7
  }), messages);
});

test('wrong secret, tampering, account substitution and rollback fail closed', async () => {
  const packageValue = await sealHistoryRecovery({
    account, revision: 7, messages, recoverySecret
  });
  await assert.rejects(openHistoryRecovery(packageValue, {
    account, recoverySecret: 'this is the wrong recovery secret'
  }), /incorrect or package integrity/);
  await assert.rejects(openHistoryRecovery({ ...packageValue, account: 'other' }, {
    account, recoverySecret
  }), /account, version, or revision/);
  await assert.rejects(openHistoryRecovery(packageValue, {
    account, recoverySecret, minimumRevision: 8
  }), /account, version, or revision/);
  const tampered = { ...packageValue,
    ciphertext: packageValue.ciphertext.slice(0, -4) + 'AAAA' };
  await assert.rejects(openHistoryRecovery(tampered, {
    account, recoverySecret
  }), /incorrect or package integrity|Non-canonical/);
});

test('history validation rejects oversized messages and malformed records', async () => {
  await assert.rejects(sealHistoryRecovery({
    account, revision: 1,
    messages: [{ peer: 'friend', mine: true, text: 'x'.repeat(501), sequence: 0 }],
    recoverySecret
  }), /message body/);
  await assert.rejects(sealHistoryRecovery({
    account, revision: 1,
    messages: [{ peer: 'friend', mine: 'yes', text: 'invalid', sequence: 0 }],
    recoverySecret
  }), /message body/);
});

test('gateway capacity preflight counts decoded ciphertext bytes exactly', () => {
  assert.equal(encodedBytes(47000).length, encodedBytes(47001).length);
  assert.equal(base64DecodedLength(encodedBytes(47000)), 47000);
  assert.equal(base64DecodedLength(encodedBytes(47001)), 47001);
  assert.throws(() => base64DecodedLength('AAAA==='), /Invalid recovery encoding/);
});
