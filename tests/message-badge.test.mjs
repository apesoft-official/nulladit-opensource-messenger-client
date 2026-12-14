import test from 'node:test';
import assert from 'node:assert/strict';
import { messageBadge, messageProfile } from '../src/message-badge.js';
import { observedAurora } from '../src/node-security.js';

test('message labels ignore untrusted profile hints and unknown formats', () => {
  const profile = observedAurora.profile;
  assert.match(messageBadge(messageProfile({version:1, profile})), /🛡️/);
  assert.match(messageBadge(profile), /🌌/);
  for (const missing of [undefined, null, '<script>', messageProfile({version:3, profile})]) {
    assert.match(messageBadge(missing), /❔/);
    assert.doesNotMatch(messageBadge(missing), /script|Aurora/);
  }
});
