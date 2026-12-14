import assert from 'node:assert/strict';
import {test} from 'node:test';
import {observedAurora, profileDetails, stagingDetails, updateEmoji, walletSecurity} from '../src/node-security.js';

test('security details remain scoped to the service, release and observation', () => {
  const observation = stagingDetails(null, false);
  assert.match(observation, /Hybrid post-quantum/);
  assert.match(observation, /2026-12-13 13:15 UTC/);
  assert.match(observation, /Hosted transfer unverified/);
  assert.doesNotMatch(walletSecurity(null), /post-quantum/);
  const report = {aurora_staging_release:'1'.repeat(40)};
  assert.doesNotMatch(stagingDetails(report,true), /release test passed|Hybrid post-quantum/i);
  report.aurora_staging_profile = observedAurora.profile;
  assert.match(stagingDetails(report,false), /Expired staging report/);
  assert.doesNotMatch(stagingDetails(report,true), /Receipt verification key advertised/);
  assert.doesNotMatch(profileDetails('unrecognized',''), /Hybrid post-quantum/);
});

test('only designated releases carry their update emoji', () => {
  assert.match(updateEmoji('Aurora Passage'),/🌌/);
  assert.match(updateEmoji(observedAurora.revision),/🌌/);
  assert.equal(updateEmoji(observedAurora.revision.slice(0,7)),'');
  assert.match(updateEmoji('Otter Passage'),/🦦/);
  assert.match(updateEmoji('Pre-Aurora'),/🛡️/);
  assert.equal(updateEmoji('ERA355'),'');
  assert.equal(updateEmoji('arbitrary 🌌'),'');
});

test('SFO3 operator update is separate from reported production and staging profiles', () => {
  for (const report of [null, {mode:'preview', aurora_staging_profile:observedAurora.profile}]) {
    const html = walletSecurity(report, Boolean(report));
    assert.match(html, /Production messages use classical encryption/);
    assert.doesNotMatch(html, /Aurora Passage|deployment is underway/);
    assert.match(stagingDetails(report,true), /Aurora Passage is staged and deployment is underway/);
    assert.match(html, /Operator update · December 14, 2026/);
    assert.doesNotMatch(html, /Hybrid post-quantum/);
  }
  for (const report of [{mode:'stopped'}, {security_profile:'unknown'}, {security_profile:observedAurora.profile}]) {
    assert.doesNotMatch(walletSecurity(report,true), /classical encryption/);
  }
});

test('expired and current gateway reports stay separate from staging', () => {
  const reported = {security_profile:observedAurora.profile};
  assert.match(walletSecurity(reported,false), /Expired report/);
  assert.doesNotMatch(walletSecurity(reported,true), /Expired report|classical encryption/);
  assert.doesNotMatch(stagingDetails(reported,true), /deployment is underway/);
  assert.doesNotMatch(stagingDetails(null,false), /Production messages use classical/);
});

test('expired and stopped gateways do not claim live classical encryption', () => {
  const expired = walletSecurity({mode:'preview'}, false);
  assert.match(expired, /Live status unknown/);
  assert.doesNotMatch(expired, /classical encryption/);
  assert.match(walletSecurity({mode:'stopped'}, true), /Gateway stopped/);
});

test('classical v1 explanation stays with the dated production statement', () => {
  for (const html of [walletSecurity(null), walletSecurity({mode:'preview'},true)]) {
    for (const term of ['X25519','HKDF-SHA-256','AES-256-GCM','Ed25519','message format v1','Message encryption suite unreported.']) {
      assert.ok(html.includes(term), term);
    }
    assert.doesNotMatch(html, /Kyber|ML-KEM|SPQR/);
  }
  for (const html of [walletSecurity({mode:'preview'},false), walletSecurity({mode:'stopped'},true),
    walletSecurity({security_profile:'unknown'},true), walletSecurity({security_profile:observedAurora.profile},true),
    stagingDetails(null,false)]) {
    assert.doesNotMatch(html, /What does classical encryption mean|message format v1/);
  }
});

test('GitHub targets are fixed public snapshots scoped to the matching release', () => {
  const live = walletSecurity(null);
  const staged = stagingDetails(null,false);
  assert.match(live,/crypto\.js#L67-L81/);
  assert.doesNotMatch(live,/aurora\/staging/);
  assert.match(staged,/transport-v3\.mjs#L13"/);
  assert.match(staged,/transport-v3\.mjs#L14"/);
  assert.match(staged,/manifest\.json/);
  assert.match(staged,/VORTICAVIUM\.md/);
  for (const [,url] of (live+staged).matchAll(/href="([^"]+)"/g)) {
    assert.match(url,/^https:\/\/github\.com\/apesoft-official\/nulladit-[a-z-]+\/blob\/[a-f0-9]{40}\//);
  }
  const next = stagingDetails({aurora_staging_release:'1'.repeat(40),aurora_staging_profile:observedAurora.profile},true);
  assert.doesNotMatch(next,/e379cd0|github\.com/);
});
