import assert from 'node:assert/strict';
import test from 'node:test';
import {auroraUpdateView, noticeCountdown, renderAuroraGovernance} from '../src/aurora-update.js';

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
  assert.match(html, /Checking the release election/);
  assert.match(html, /Aurora Covenant · CA 0x738Ebf0d99D2a0c92d7A667b825ae8aa771E9e4e/);
  assert.match(html, /Public delivery with the candidate is pending/);
  assert.match(html, /<button type="button" disabled>Install update \(Aurora Passage\) on my node<\/button>/);
});

test('governance display uses exact UTC seconds and hides stale release links on error', () => {
  const elements = new Map();
  const root = { getElementById(id) {
    if (!elements.has(id)) elements.set(id, {});
    return elements.get(id);
  } };
  const status = {};
  const opened = Date.parse('2026-12-03T05:43:39Z') / 1000;
  const closes = opened + 30 * 86_400;
  renderAuroraGovernance(root, status, {phase: 'voting', opened, closes, chainTime: opened, block: '73192744'});
  assert.equal(elements.get('aurora-vote-open').dateTime, '2026-12-03T05:43:39.000Z');
  assert.equal(elements.get('aurora-vote-close').dateTime, '2027-01-02T05:43:39.000Z');
  assert.match(status.textContent, /30d 0h 0m remaining/);
  assert.equal(elements.get('aurora-release-record').hidden, true);
  renderAuroraGovernance(root, status, {phase: 'recorded', opened, closes, executable: closes + 7 * 86_400, chainTime: closes + 7 * 86_400, block: '9'});
  assert.equal(elements.get('aurora-release-record').hidden, false);
  renderAuroraGovernance(root, status);
  assert.equal(elements.get('aurora-release-record').hidden, true);
});
