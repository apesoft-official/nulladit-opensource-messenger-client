import assert from 'node:assert/strict';
import test from 'node:test';
import {auroraUpdateView, noticeCountdown} from '../src/aurora-update.js';

test('proposal notice starts at publication, expires after thirty days and never restarts', () => {
  const opened = Date.parse('2026-12-03T04:55:30Z');
  const closed = Date.parse('2027-01-02T04:55:30Z');
  assert.equal(noticeCountdown(opened-1), 'Scheduled');
  assert.equal(noticeCountdown(opened), '30d 0h 0m remaining');
  assert.equal(noticeCountdown(closed-1), '0d 0h 1m remaining');
  assert.equal(noticeCountdown(closed), 'Notice period ended');
  assert.equal(noticeCountdown(closed+86_400_000), 'Notice period ended');
});

test('proposal distinguishes the vote and pilot and exposes only an inert installation control', () => {
  const html = auroraUpdateView();
  assert.match(html, /Awaiting a verified election/);
  assert.match(html, /Public delivery with the candidate is pending/);
  assert.match(html, /<button type="button" disabled>Install update \(Aurora Covenant\) on my node<\/button>/);
});
