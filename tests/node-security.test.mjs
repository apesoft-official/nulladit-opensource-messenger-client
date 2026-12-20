import assert from 'node:assert/strict';
import {test} from 'node:test';
import {messagingPanels, observedAurora, profileDetails, stagingDetails, updateEmoji, walletSecurity} from '../src/node-security.js';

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
    assert.match(html, /Aurora Passage is fully live on SFO3/);
    assert.doesNotMatch(html, /classical encryption|deployment is underway/);
    assert.doesNotMatch(stagingDetails(report,true), /deployment is underway|is fully live on SFO3/);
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

test('expired and stopped gateways do not announce a live release', () => {
  const expired = walletSecurity({mode:'preview'}, false);
  assert.match(expired, /Live status unknown/);
  assert.doesNotMatch(expired, /is fully live on SFO3/);
  assert.match(walletSecurity({mode:'stopped'}, true), /Gateway stopped/);
});

test('the SFO3 announcement never substitutes staging data for a signed live profile', () => {
  const production = (report, fresh, official = true) =>
    messagingPanels(report,fresh,official,'','').split('<section class="node-staging"')[0];
  const live = production(null,false);
  assert.match(live,/Aurora Passage is fully live on SFO3/);
  assert.match(live,/Awaiting signed node report/);
  assert.match(live,/signed production encryption profile is still pending/);
  assert.match(live,/4b696f5e967b0f8307cfc74e0b375d43e8700153/);
  assert.match(live,/X25519 with ML-KEM-768/);
  assert.match(live,/node\.nulladit\.org\/ratchet\/v3\/config/);
  assert.doesNotMatch(production({mode:'public'},true,false),/4b696f5|Dated profile record/);
  assert.doesNotMatch(live,/classical encryption|Verified staging snapshot|Kyber1024|e379cd0/);
  for (const report of [{mode:'stopped'}, {release:'Pre-Aurora'}, {release:'Otter Passage'},
      {security_profile:'unknown'}, {security_profile:observedAurora.profile}]) {
    assert.doesNotMatch(production(report,true),/is fully live on SFO3|Operator update/);
  }
  assert.doesNotMatch(production({mode:'public'},false), /is fully live on SFO3/);
  assert.doesNotMatch(production({mode:'public'},true,false), /SFO3|Operator update|Aurora Passage/);
});

test('GitHub targets are fixed public snapshots scoped to the matching release', () => {
  const live = walletSecurity(null);
  const staged = stagingDetails(null,false);
  assert.match(live,/MESSAGING-REGISTRAR-MAINNET\.md/);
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

test('all operators show evidence in both panels without expanding controls', () => {
  for (const official of [true, false]) {
    const html = messagingPanels(official ? null : {mode:'public'}, !official, official, '', '');
    assert.ok(html.indexOf('Production — what carries messages now') < html.indexOf('Staging — what is being tested ·'));
    assert.match(html,/aria-label="Production evidence"/);
    assert.match(html,/aria-label="Staging evidence"/);
    assert.doesNotMatch(html, /<details|<summary/);
    if (official) {
      for (const file of ['gateway.json','manifest.json','verify.mjs','staging.test.mjs']) assert.ok(html.includes(file));
      assert.match(html,/Production approval was off/);
      assert.match(html,/f992956d1db322e812677c825ac16e1d5e813b222c54c37670163a40048894d0/);
    } else {
      assert.match(html,/No staging release/);
      assert.doesNotMatch(html,/SFO3|Operator update|classical encryption|e379cd0|Verified staging snapshot/);
    }
  }
});

test('a signed hybrid declaration is not evidence of a production exchange', () => {
  for (const official of [true,false]) {
    const html = messagingPanels({mode:'public',security_profile:observedAurora.profile},true,official,'','');
    assert.match(html,/Matching algorithm definitions/);
    assert.match(html,/No verified production build match/);
    assert.doesNotMatch(html,/Operator update|Verified staging snapshot/);
  }
  const sameBuild = messagingPanels({mode:'public',aurora_staging_release:observedAurora.revision,
    aurora_staging_profile:observedAurora.profile}, true, false, '', '');
  assert.match(sameBuild,/Release reference only/);
  assert.doesNotMatch(sameBuild,/Verified staging snapshot|Operator update|December 2 release test passed/);
});

test('release icons stay in their own headings as node reports change', () => {
  const panels = (report, fresh = true, official = false) => messagingPanels(report, fresh, official, '', '');
  const staged = {mode:'public', aurora_staging_release:observedAurora.revision};
  const official = panels(null,false,true);
  assert.match(official, /<h4><span[^>]+>🌌<\/span> Production — what carries messages now · Aurora Passage · 4b696f5 · ML-KEM-768<\/h4>/);
  assert.match(official, /<h4><span[^>]+>🌌<\/span> Staging — what is being tested · Test build e379cd0 · Kyber1024<\/h4>/);
  assert.equal(official.match(/update-emoji/g).length, 2);
  assert.doesNotMatch(walletSecurity(null), /update-emoji/);
  assert.equal(panels(staged).match(/update-emoji/g).length, 1);
  assert.match(panels({...staged,release:'Otter Passage'}), /🦦<\/span> Production/);
  assert.doesNotMatch(panels({security_profile:observedAurora.profile}), /🌌<\/span> Production/);
  assert.doesNotMatch(panels({release:'Pre-Aurora'},false), /update-emoji/);
  for (const report of [{mode:'stopped'}, {security_profile:'unknown'}]) {
    assert.doesNotMatch(panels(report,true,true).split('<section class="node-staging"')[0], /update-emoji/);
  }
});

test('a matching profile alone does not identify the operator’s messaging release', () => {
  const html = messagingPanels({mode:'public',security_profile:observedAurora.profile},true,false,'','');
  assert.doesNotMatch(html.split('<section class="node-staging"')[0], /Aurora Passage|SFO3/);
  assert.match(html,/No final approved public implementation/);
  assert.match(html,/Ratchets refresh the keys/);
  assert.doesNotMatch(stagingDetails(null,false),/December 2 release test passed/);
});

test('unknown staging revisions have no Aurora label or borrowed links', () => {
  const html = messagingPanels({mode:'public',aurora_staging_release:'a'.repeat(40)},true,false,'','');
  assert.match(html,/Release unverified/);
  assert.doesNotMatch(html,/Aurora Passage|e379cd0|github.com/);
});

test('SFO3 separates its production endpoint from the distinct test gateway', () => {
  const [live,stage] = messagingPanels(null,false,true,'','').split('<section class="node-staging"');
  assert.match(live,/4b696f5 · ML-KEM-768/);
  assert.match(stage,/Separate test gateway/);
  assert.doesNotMatch(stage,/4b696f5|Staging — what is being tested · Aurora Passage/);
  const independent = messagingPanels({mode:'public',aurora_staging_release:observedAurora.revision},true,false,'','');
  assert.doesNotMatch(independent,/4b696f5|Kyber1024|Separate test gateway/);
});

test('Active Nodes distinguishes the source build from the gateway profile', () => {
  const panel = messagingPanels(null, false, true, '', '').split('node-staging')[0];
  assert.match(panel, /This browser build<\/strong> uses Classical v1/);
  assert.doesNotMatch(panel, /This browser build includes Aurora Passage|Browser release details/);
  assert.match(panel, /gateway profile combines X25519 with ML-KEM-768/);
  assert.match(panel, /individual message/);
});

test('Active Nodes only describes Aurora when the build supplies a provider', async t => {
  const {mkdtemp, readFile, writeFile, rm} = await import('node:fs/promises');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const {pathToFileURL} = await import('node:url');
  const source = await readFile(new URL('../src/node-security.js', import.meta.url));
  for (const [stub, present] of [['{verify(){}, contacts(){}, mount(){}}', true], ['{}', false]]) {
    const dir = await mkdtemp(join(tmpdir(), 'node-evidence-'));
    t.after(() => rm(dir, {recursive:true,force:true}));
    await writeFile(join(dir,'package.json'), '{"type":"module"}');
    await writeFile(join(dir,'aurora-provider.js'), 'export default ' + stub + ';');
    await writeFile(join(dir,'node-security.js'), source);
    const {messagingPanels} = await import(pathToFileURL(join(dir,'node-security.js')));
    const panel = messagingPanels(null,false,true,'','').split('node-staging')[0];
    assert.doesNotMatch(panel, /Classical v1|ships without an Aurora provider/);
    assert.equal(panel.includes('This browser build includes Aurora Passage.'), present);
    assert.equal(panel.includes("A missing message label leaves"), present);
    assert.equal(panel.includes('Browser encryption profile unconfirmed.'), !present);
    assert.equal(panel.includes('href="/src/aurora/release-identity.json"'), present);
    assert.equal(panel.includes('href="/encryption/"'), present);
    assert.match(panel, /cannot verify an individual message/);
    for (const report of [{mode:'stopped'}, {security_profile:'unknown'}]) {
      assert.doesNotMatch(messagingPanels(report,true,true,'',''), /Browser release details/);
    }
  }
});

test('the December 19 browser record points to the dated observation', () => {
  const panel = messagingPanels(null,false,true,'','');
  assert.ok(panel.includes('https://github.com/apesoft-official/nulladit-opensource-messenger-client/blob/67e482a6b9d2abe3044ff18f930ecb3f1e813bfa/docs/active-nodes.md#browser-build-and-message-evidence'));
  assert.match(panel,/December 19 browser and gateway evidence/);
  assert.doesNotMatch(panel,/December 15 profile record/);
});
