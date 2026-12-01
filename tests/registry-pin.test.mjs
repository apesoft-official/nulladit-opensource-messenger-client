import test from 'node:test';
import assert from 'node:assert/strict';
import { requirePinnedRegistry } from '../src/registry-pin.js';

const pinned = '0x1234567890123456789012345678901234567890';

test('accepts only the independently configured registry address', async t => {
  await t.test('returns the matching configured address', () => {
    assert.equal(requirePinnedRegistry(pinned, pinned.toLowerCase()), pinned);
  });
  await t.test('rejects a different registry address', () => {
    assert.throws(() => requirePinnedRegistry(pinned, '0x2234567890123456789012345678901234567890'));
  });
  await t.test('rejects a missing or malformed configured address', () => {
    assert.throws(() => requirePinnedRegistry(undefined, pinned));
    assert.throws(() => requirePinnedRegistry('0x1234', pinned));
  });
  await t.test('rejects a missing or malformed node address', () => {
    assert.throws(() => requirePinnedRegistry(pinned, undefined));
    assert.throws(() => requirePinnedRegistry(pinned, 'not-an-address'));
  });
});
