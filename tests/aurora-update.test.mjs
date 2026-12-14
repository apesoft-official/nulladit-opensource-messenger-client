import assert from 'node:assert/strict';
import test from 'node:test';
import { auroraUpdateView, noticeCountdown } from '../src/aurora-update.js';

const opened = Date.parse('2026-12-03T04:55:30Z');
const closed = opened + 30 * 86_400_000;
const transactionHash = '0x' + 'a'.repeat(64);
const opening = { chainId: 324, transactionHash, blockTimestamp: opened / 1000 };

test('the timer and explorer link are absent until a verified opening is recorded', () => {
  for (const record of [null, { ...opening, chainId: 1 }, { ...opening, transactionHash: '' },
    { ...opening, blockTimestamp: 0 }]) {
    assert.match(noticeCountdown(closed, record), /Awaiting a verified/);
    assert.doesNotMatch(auroraUpdateView(record), /id="aurora-notice-countdown"|explorer\.zksync\.io\/tx\//);
  }
});

test('the recorded ZKsync block determines the countdown and direct transaction link', () => {
  assert.equal(noticeCountdown(opened - 1, opening), 'Scheduled');
  assert.equal(noticeCountdown(opened, opening), '30d 0h 0m remaining');
  assert.equal(noticeCountdown(closed - 1, opening), '0d 0h 1m remaining');
  assert.equal(noticeCountdown(closed, opening), 'Voting period ended');

  const html = auroraUpdateView(opening);
  assert.ok(html.includes('href="https://explorer.zksync.io/tx/' + transactionHash + '"'));
  assert.ok(html.includes(new Date(closed).toISOString()));
});

test('the proposal links to clean GitHub test results and keeps installation disabled', () => {
  const html = auroraUpdateView();
  assert.match(html, /Awaiting a verified Aurora Passage election-opening transaction/);
  assert.match(html, /Public delivery with the candidate is pending/);
  assert.match(html, /<button type="button" disabled>Install update \(Aurora Passage\) on my node<\/button>/);
  assert.ok(html.includes('href="https://staging.nulladit.org/mobile-staging/?gateway=https://staging-node.nulladit.org&amp;release=e379cd034104f9d9f40fbf09290d02e2cf4ca866"'));
  const links = [...html.matchAll(/href="([^"]*)"/g)].map(([, url]) => new URL(url.replaceAll('&amp;', '&'), 'https://nulladit.org/'));
  const directory = 'https://nulladit.org/?client=1&view=active-nodes';
  assert.ok(links.some(url => url.href === directory));
  assert.ok(links.some(url => url.pathname.endsWith('aurora-passage-test-results.md')));
  assert.ok(links.every(url => (url.hostname === 'github.com' && url.search === '') ||
    url.href === directory || url.href === 'https://staging.nulladit.org/mobile-staging/?gateway=https://staging-node.nulladit.org&release=e379cd034104f9d9f40fbf09290d02e2cf4ca866'));
});
