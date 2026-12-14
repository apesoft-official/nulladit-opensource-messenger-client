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
    <h5>Encryption evidence · Aurora Passage e379cd0</h5>
    <p><strong>${isSfo3 ? 'Verified staging snapshot' : 'Release reference only'}</strong> · December 13, 2026</p>
    <p>The SFO3 snapshot matches the published browser files and gateway configuration. ${isSfo3 ? 'Production approval was off.' : 'This is not a test of this operator’s node.'}</p>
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
    <dl>
      <dt>Initial key agreement</dt><dd>X25519 + Kyber1024 (Round 3, pre-FIPS 203)</dd>
      <dt>Ongoing key updates</dt><dd>X25519 Double Ratchet + SPQR v1 with ML-KEM-768</dd>
    </dl>
    <small>${safeSource}</small>
  </section>`;
}

export function stagingDetails(report, fresh, isSfo3 = true) {
  if (!isSfo3 && !report?.aurora_staging_release) {
    return '<section class="node-evidence" aria-label="Staging evidence"><h5>Encryption evidence</h5><p>No staging release or encryption profile is available for this node.</p></section>';
  }
  const revision = report?.aurora_staging_release;
  // A newer signed observation that omits its profile cannot confirm an older one.
  const hasReport = Boolean(report);
  const profile = hasReport ? report.aurora_staging_profile : observedAurora.profile;
  const source = hasReport
    ? (fresh ? 'Node-reported staging configuration.' : 'Expired staging report.')
    : 'Staging endpoint observation · ' + observedAurora.checked;
  const receipt = (!hasReport || report.aurora_receipt_key === true)
    ? '<p>Receipt verification key advertised</p>' : '';
  const rollout = !isSfo3 || report?.security_profile === observedAurora.profile || report?.mode === 'stopped'
    ? '' : '<p>Aurora Passage is staged and deployment is underway. Production activation remains unconfirmed.</p><small>Operator update · December 14, 2026</small>';
  const release = hasReport ? revision : observedAurora.revision;
  return rollout + profileDetails(profile, source) + receipt +
    (release === observedAurora.revision ? stagingReferences(profile, isSfo3) : '<section class="node-evidence" aria-label="Staging evidence"><h5>Encryption evidence</h5><p>No verified GitHub link for this staging release.</p></section>') +
    (isSfo3 ? historyDetails(release) : '');
}

export function historyDetails(revision) {
  const testedRevision = revision === observedAurora.revision;
  return '<section class="node-security" aria-label="History transfer"><h5>Vorticavium wormholes</h5>' +
    (testedRevision
      ? '<p>December 2 release test passed. Two devices used an authenticated invitation to transfer 16 messages in 180 fixed-size writes. The receiving browser restored the messages after restart.</p><small>Hosted transfer unverified.</small>' + github(clientSource + 'docs/VORTICAVIUM.md', 'Vorticavium research on GitHub')
      : '<p>Transfer verification is unavailable for the reported revision.</p>') +
    '</section>';
}

function classicalDetails() {
  return `<h5>What does classical encryption mean?</h5>
    <p>Your browser encrypts each message before sending it. “Classical” means the key exchange and signatures are designed to resist attacks by conventional computers. They are not designed to withstand a sufficiently powerful quantum computer.</p>
    <dl>
      <dt>Key agreement · ${github(clientSource + 'src/crypto.js#L67-L81', 'X25519')}</dt><dd>Your browser combines a fresh private key with the recipient’s public key to establish a shared secret.</dd>
      <dt>Message key · ${github(clientSource + 'src/crypto.js#L82-L96', 'HKDF-SHA-256')}</dt><dd>Your browser derives a key for this message from the shared secret. This v1 format has no ongoing chat ratchet.</dd>
      <dt>Encryption · ${github(clientSource + 'src/crypto.js#L98-L117', 'AES-256-GCM')}</dt><dd>This protects the message text and lets the recipient detect changes.</dd>
      <dt>Signature · ${github(clientSource + 'src/crypto.js#L56-L65', 'Ed25519')}</dt><dd>The browser signs the encrypted message. For wallet chats it uses a session signing key, so the signature can be checked with the matching public key.</dd>
    </dl>
    <small>GitHub · ${github(clientSource + 'src/wallet-message.js#L73-L102', 'Wallet chat')} · ${github(clientSource + 'src/wallet-message.js#L226-L237', 'Wallet submission')} · ${github(clientSource + 'src/crypto.js#L67-L175', 'message format v1')} · ${github(clientSource + 'src/api.js#L139-L154', 'Standard client send')}<br>These links identify the public client source. The running gateway version is unconfirmed.</small>`;
}

export function walletSecurity(report, fresh = false) {
  const registration = report ? report.registration : 'era-permanent-v1';
  const enrollment = registration === 'era-permanent-v1'
    ? '<p>' + github(clientSource + 'docs/MESSAGING-REGISTRAR-MAINNET.md', 'Permanent ZKsync Era wallet registration') + '</p>' : '<p>Registration mode unreported.</p>';
  const rollout = report && !fresh ? '<p><strong>Live status unknown. Report expired.</strong></p>'
    : report?.mode === 'stopped' ? '<p><strong>Gateway stopped.</strong></p>'
    : !report?.security_profile
    ? '<p><strong>Production messages use classical encryption.</strong></p><small>Operator update · December 14, 2026</small>' + classicalDetails()
    : '';
  return '<section class="node-security" aria-label="Production encryption">' +
    rollout + (report?.security_profile
      ? profileDetails(report.security_profile, fresh ? 'From the gateway report.' : 'Expired report. Current encryption unverified.')
      : '<small>Signed node report: <span>Message encryption suite unreported.</span></small>') +
    '<h5>Wallet registration</h5>' + enrollment +
    (!report ? '<small>Wallet endpoint observation · ' + observedAurora.checked + '</small>' : '') + '</section>';
}

function productionEvidence(report, recognized, classical) {
  const basis = recognized
    ? 'The signed node report identifies a hybrid configuration. It does not verify the encryption negotiated for a particular conversation.'
    : classical ? 'The operator describes classical messaging. The linked code documents the browser client.'
    : 'No current, recognized encryption profile is available for this node.';
  return `<section class="node-evidence" aria-label="Production evidence">
    <h5>Encryption evidence</h5><p>${basis}</p>
    ${recognized ? '<p>' + github(transportSource + '#L9-L15', 'GitHub · Matching algorithm definitions') + ' · Profile reference only. No verified production build match.</p>' : ''}
    <small>Live message encryption has not been independently verified for this node.</small>
  </section>`;
}

export function messagingPanels(report, fresh, isSfo3, gatewayHtml, observationHtml) {
  const current = fresh && report?.mode !== 'stopped';
  const recognized = current && report?.security_profile === observedAurora.profile;
  const classical = isSfo3 && (!report || (current && !report.security_profile));
  // Only use this node's production evidence for its live heading.
  const productionRelease = classical ? 'Pre-Aurora'
    : recognized ? 'Aurora Passage'
    : current && !report?.security_profile ? report?.release : null;
  const live = isSfo3 ? walletSecurity(report, fresh)
    : profileDetails(report?.security_profile, fresh ? 'From the signed node report.' : 'Expired report. Current encryption unverified.');
  const hasStage = isSfo3 || Boolean(report?.aurora_staging_release);
  return `<section class="node-production" aria-label="Production messaging">
    <h4>${updateEmoji(productionRelease)}Production · Live messaging</h4>
    ${live}
    ${productionEvidence(report, recognized, classical)}
    ${gatewayHtml}
  </section>
  <section class="node-staging" aria-label="${hasStage ? 'Aurora staging' : 'Staging'}">
    <div><h4>${hasStage ? updateEmoji('Aurora Passage') + 'Staging · Aurora Passage' : 'Staging · No report'}</h4>
    <strong>Test environment only</strong></div>
    ${observationHtml}
    ${stagingDetails(report, fresh, isSfo3)}
  </section>`;
}
