import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('only Wallet and My Node include the PELAVIUM test credit card', async () => {
  const source = await readFile(new URL('../src/console.js', import.meta.url), 'utf8');
  const views = source.split(/^function /m).slice(1);
  const placements = views.flatMap(view =>
    Array.from(view.matchAll(/\$\{\s*pelaviumTestCreditsCard\(\)\s*\}/g), () => view.split('(')[0])
  );
  assert.deepEqual(placements.sort(), ['myNodeView', 'walletView']);
  assert.equal(source.match(/PELAVIUM test credits/g)?.length, 1);
  assert.match(source, /cannot be redeemed for NULL22, now or after launch/);
});
