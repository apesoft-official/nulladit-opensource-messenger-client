import provider from './aurora-provider.js';

// Human-readable names for owner-designated update families. A release label
// comes from the enrolled operator or the dated deployment record.
const designations = new Map([
  ['Pre-Aurora', '🛡️'], ['Aurora Passage', '🌌'], ['Otter Passage', '🦦'],
  ['Polaris Passage V1', '⚛️1️⃣'], ['Polaris Passage V2', '⚛️2️⃣'],
]);

export const observedAurora = Object.freeze({
  revision: 'e379cd034104f9d9f40fbf09290d02e2cf4ca866',
  checked: '2026-12-13 13:15 UTC',
  profile: 'nulladit-signal-hybrid-v3-kyber1024-spqr-mlkem768',
});

export function updateEmoji(release) {
  const family = release === observedAurora.revision ? 'Aurora Passage' : release;
  const emoji = designations.get(family);
  return emoji ? '<span class="update-emoji" aria-hidden="true" title="' + family + '">' + emoji + '</span> ' : '';
}

// Only fixed, public source snapshots belong here. Never build links from report fields.
const clientSource = 'https://github.com/apesoft-official/nulladit-opensource-messenger-client/blob/9c60ab58c09b62db22de1cf425dc016cbc134956/';
const stagingSource = 'https://github.com/apesoft-official/nulladit-deployed-open-source-encryption-logic/blob/86d6268e70f7766874fbb87ba13f144331f639a8/aurora/staging/e379cd0/';
const transportSource = stagingSource + 'source/browser/gateway-transport-v3.mjs';

function github(url, label) {
  return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function stagingReferences(profile, isSfo3) {
  const ratchets = profile === observedAurora.profile
    ? `<p>Initial agreement: ${github(transportSource + '#L11-L12', 'X25519 and Kyber1024')}.</p>
       <p>Key updates: ${github(transportSource + '#L13', 'X25519 Double Ratchet')} and ${github(transportSource + '#L14', 'Sparse Post-Quantum Ratchet (SPQR v1, ML-KEM-768)')}.</p>`
    : '';
  return `<section class="node-evidence" aria-label="Staging evidence">
    <h5>Encryption evidence · Test build e379cd0</h5>
    <p><strong>${isSfo3 ? 'Verified staging snapshot' : 'Release reference only'}</strong> · December 13, 2026</p>
    <p>The published files match the dated SFO3 snapshot. The links describe the configuration and transport. This snapshot does not include the ratchet implementation. ${isSfo3 ? 'Production approval was off in this December 13 staging snapshot.' : 'This is not a test of this operator’s node. Its approval status is unknown.'}</p>
    <p>${github(stagingSource + 'gateway.json#L3-L14', 'Gateway profile and approval flags')} · ${github(stagingSource + 'verify.mjs', 'Verification code')} · ${github(stagingSource + 'staging.test.mjs', 'Test cases')}</p>
    <p>${github(stagingSource + 'README.md', 'Staging verification')} · ${github(stagingSource + 'manifest.json', 'Release hashes')} · ${github(stagingSource + 'source/mobile-staging/app.js', 'Browser preflight')}</p>
    ${ratchets}
    <p>${github(transportSource, 'Multi-device transport v3')} · ${github(transportSource + '#L250-L262', 'Signed storage receipts')} · ${github(transportSource + '#L414-L488', 'History transfer')}</p>
    <small>Browser transport SHA-256</small>
    <code>f992956d1db322e812677c825ac16e1d5e813b222c54c37670163a40048894d0</code>
    <p><strong>Unverified</strong> · The published checks do not establish that the ratchet provider ran or that a live message used hybrid encryption.</p>
  </section>`;
}

export function profileDetails(profile, source) {
  // Only constant copy is rendered. Unknown profiles never inherit these labels.
  if (profile !== observedAurora.profile) return '<p>Encryption profile unreported or unrecognized.</p>';
  const safeSource = String(source).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return `<section class="node-security" aria-label="Encryption profile">
    <h5>Hybrid post-quantum encryption</h5>
    <p>Devices combine a conventional key exchange with one designed to resist quantum attacks. Ratchets refresh the keys as messages are exchanged. This describes the profile only.</p>
    <dl>
      <dt>Initial key agreement</dt><dd>X25519 + Kyber1024 (Round 3, pre-FIPS 203)</dd>
      <dt>Ongoing key updates</dt><dd>X25519 Double Ratchet + SPQR v1 with ML-KEM-768</dd>
    </dl>
    <small>${safeSource}</small>
  </section>`;
}

export function stagingDetails(report, fresh, isSfo3 = true) {
  if ((!isSfo3 || report) && !report?.aurora_staging_release && !report?.aurora_staging_profile) {
    return '<section class="node-evidence" aria-label="Staging evidence"><h5>Encryption evidence</h5><p>No staging release or encryption profile is available for this node. Approval is unknown.</p></section>';
  }
  const revision = report?.aurora_staging_release;
  // A newer signed observation that omits its profile cannot confirm an older one.
  const hasReport = Boolean(report);
  const profile = hasReport ? report.aurora_staging_profile : observedAurora.profile;
  const source = hasReport
    ? (fresh ? 'Node-reported staging configuration.' : 'Expired staging report.')
    : 'Staging snapshot · ' + observedAurora.checked + ' · Configuration rechecked December 14, 2026';
  const receipt = (!hasReport || report.aurora_receipt_key === true)
    ? '<p>Receipt verification key advertised</p>' : '';
  const release = hasReport ? revision : observedAurora.revision;
  return profileDetails(profile, source) + receipt +
    (release === observedAurora.revision ? stagingReferences(profile, isSfo3) : '<section class="node-evidence" aria-label="Staging evidence"><h5>Encryption evidence</h5><p>No verified GitHub link or approval evidence for this staging release.</p></section>') +
    (isSfo3 ? historyDetails(release) : '');
}

export function historyDetails(revision) {
  const testedRevision = revision === observedAurora.revision;
  return '<section class="node-security" aria-label="History transfer"><h5>Vorticavium wormholes</h5>' +
    (testedRevision
      ? '<p>Vorticavium research studies how to copy saved messages between approved devices through a temporary encrypted connection. This snapshot does not verify a completed transfer.</p><small>Hosted transfer unverified.</small>' + github(clientSource + 'docs/VORTICAVIUM.md', 'Vorticavium research on GitHub')
      : '<p>Transfer verification is unavailable for the reported revision.</p>') +
    '</section>';
}

// The operator announcement is scoped to SFO3. A newer explicit release,
// stopped gateway or expired report takes precedence over this fallback.
function operatorAurora(report, fresh) {
  if (!report) return true;
  if (!fresh || report.mode === 'stopped' || report.security_profile) return false;
  return !designations.has(report.release) || report.release === 'Aurora Passage';
}

export function walletSecurity(report, fresh = false) {
  const registration = report ? report.registration : 'era-permanent-v1';
  const enrollment = registration === 'era-permanent-v1'
    ? '<p>' + github(clientSource + 'docs/MESSAGING-REGISTRAR-MAINNET.md', 'Permanent ZKsync Era wallet registration') + '</p>' : '<p>Registration mode unreported.</p>';
  const rollout = report && !fresh ? '<p><strong>Live status unknown. Report expired.</strong></p>'
    : report?.mode === 'stopped' ? '<p><strong>Gateway stopped.</strong></p>'
    : operatorAurora(report, fresh)
    ? '<p><strong>Apesoft reports that Aurora Passage is fully live on SFO3.</strong></p><small>Operator update · December 14, 2026</small>'
    : report.security_profile === observedAurora.profile ? '<p><strong>Hybrid profile reported by SFO3</strong></p>' : '';
  return '<section class="node-security" aria-label="Production encryption">' +
    rollout + (report?.security_profile
      ? profileDetails(report.security_profile, fresh ? 'From the gateway report.' : 'Expired report. Current encryption unverified.')
      : report ? '<small>Signed node report: <span>Message encryption suite unreported.</span></small>'
      : '<small>Awaiting signed node report.</small>') +
    '<h5>Wallet registration</h5>' + enrollment +
    (!report ? '<small>Wallet endpoint observation · ' + observedAurora.checked + '</small>' : '') + '</section>';
}

// Use the same bundled module as Messages. This describes client capability
// only. A gateway announcement cannot establish what a device negotiated.
function browserEvidence() {
  const guide = '<a href="/encryption/">How to check message labels</a>';
  if (provider === null) {
    return '<p><strong>This browser build</strong> uses Classical v1 (X25519 and AES-256-GCM). It does not include an Aurora provider.</p>';
  }
  if (typeof provider?.verify !== 'function' || typeof provider?.mount !== 'function' ||
      typeof provider?.contacts !== 'function') {
    return '<p>Browser encryption profile unconfirmed.</p>';
  }
  return '<p><strong>This browser build includes Aurora Passage.</strong> A missing message label leaves that message’s protection unconfirmed.</p>' +
    '<p><a href="/src/aurora/release-identity.json">Browser release details</a> · ' + guide + '</p>';
}

function productionEvidence(recognized, announced) {
  const basis = recognized
    ? 'The signed node report identifies a hybrid configuration. It does not verify the encryption negotiated for a particular conversation.'
    : announced ? 'A signed production encryption profile is still pending. A gateway configuration alone cannot verify an individual message.'
    : 'No current, recognized encryption profile is available for this node.';
  return `<section class="node-evidence" aria-label="Production evidence">
    <h5>Encryption evidence</h5>
    ${announced ? browserEvidence() : ''}
    <p>${basis}</p>
    ${announced ? `<p><strong>Production gateway configuration · December 19, 2026</strong></p>
      <p>Observed gateway revision · <code>4b696f5e967b0f8307cfc74e0b375d43e8700153</code></p>
      <p>The public endpoint reported production and profile approval enabled. This dated observation is separate from a signed node report.</p>
      <p>The gateway profile combines X25519 with ML-KEM-768 for initial key agreement. Devices use these methods to establish a shared secret.</p>
      <p>The X25519 Double Ratchet refreshes conventional keys. The Sparse Post-Quantum Ratchet (SPQR v1) uses ML-KEM-768 to add fresh key material designed to resist quantum attacks.</p>
      <p>${github('https://node.nulladit.org/ratchet/v3/config','Current gateway configuration')} · ${github('https://github.com/apesoft-official/nulladit-opensource-messenger-client/blob/67e482a6b9d2abe3044ff18f930ecb3f1e813bfa/docs/active-nodes.md#browser-build-and-message-evidence','December 19 browser and gateway evidence')}</p>` : ''}
    ${recognized ? '<p>' + github(transportSource + '#L9-L15', 'GitHub · Matching algorithm definitions') + ' · Profile reference only. No verified production build match.</p>' : ''}
    ${announced ? '' : '<p>No final approved public implementation has been matched to this node’s running messaging build.</p>'}
    <small>Live message encryption has not been independently verified for this node.</small>
  </section>`;
}

export function messagingPanels(report, fresh, isSfo3, gatewayHtml, observationHtml) {
  const current = fresh && report?.mode !== 'stopped';
  const recognized = current && report?.security_profile === observedAurora.profile;
  const announced = isSfo3 && operatorAurora(report, fresh);
  // Only use this node's production evidence for its live heading.
  const productionRelease = announced ? 'Aurora Passage'
    : current && (!report?.security_profile || recognized) ? report?.release : null;
  const live = isSfo3 ? walletSecurity(report, fresh)
    : profileDetails(report?.security_profile, fresh ? 'From the signed node report.' : 'Expired report. Current encryption unverified.');
  const stage = report ? report.aurora_staging_release : isSfo3 ? observedAurora.revision : null;
  const hasStage = Boolean(stage || report?.aurora_staging_profile);
  const knownTest = stage === observedAurora.revision;
  const testProfile = report ? report.aurora_staging_profile : isSfo3 ? observedAurora.profile : null;
  const stageLabel = knownTest ? updateEmoji('Aurora Passage') + 'Staging — what is being tested · Test build e379cd0' +
    (testProfile === observedAurora.profile ? ' · Kyber1024' : '')
    : hasStage ? 'Staging — what is being tested · Release unverified' : 'Staging — what is being tested · No report';
  return `<section class="node-production" aria-label="Production messaging">
    <h4>${updateEmoji(productionRelease)}Production — what carries messages now${announced ? ' · Aurora Passage · 4b696f5 · ML-KEM-768' : productionRelease === 'Aurora Passage' ? ' · Aurora Passage' : ''}</h4>
    ${live}
    ${productionEvidence(recognized, announced)}
    ${gatewayHtml}
  </section>
  <section class="node-staging" aria-label="${stage === observedAurora.revision ? 'Aurora staging' : 'Staging'}">
    <div><h4>${stageLabel}</h4>
    <strong>${knownTest && announced ? 'Separate test gateway. This build is for testing only. Production runs a different version according to Apesoft.' : 'Test environment only'}</strong></div>
    ${observationHtml}
    ${stagingDetails(report, fresh, isSfo3)}
  </section>`;
}
