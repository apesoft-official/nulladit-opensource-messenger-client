import { preflightLink } from './aurora-readiness.js';
// Populate only after the successful election-opening receipt and its block
// timestamp have been reconciled against the exact Aurora Passage proposal.
const verifiedOpening = null;
const noticeDuration = 30 * 86_400_000;
const waiting = 'Awaiting a verified Aurora Passage election-opening transaction.';
const repo = 'https://github.com/apesoft-official/nulladit-opensource-messenger-client';
const evidence = [
  ['Frozen candidate and Frankfurt staging results', repo + '/blob/main/docs/proposals/aurora-passage-test-results.md'],
  ['Candidate history-transfer adapter tests', repo + '/blob/66c6e9d72e71426259138897aa4751e978792edf/tests/aurora-passage-adapter.test.mjs'],
  ['Public client node capability and browser tests', repo + '/pull/127'],
  ['Earlier VORTICAVIUM research results', 'https://github.com/apesoft-official/nulladit-pelavium/blob/e0891e6f4faee04e1771676d555eb89615578ee6/research/CRYPTOTHERMAL-POOL-COST-HYPOTHESIS.md#prior-project-evidence-not-a-result-of-the-proposed-pool'],
];

function openingDetails(opening) {
  if (opening?.chainId !== 324 || typeof opening.transactionHash !== 'string' ||
      !/^0x[0-9a-f]{64}$/i.test(opening.transactionHash) ||
      !Number.isSafeInteger(opening.blockTimestamp) || opening.blockTimestamp <= 0 ||
      opening.blockTimestamp >= 253_402_300_799 - noticeDuration / 1000) return null;
  const opened = opening.blockTimestamp * 1000;
  return { opened, closes: opened + noticeDuration,
    url: 'https://explorer.zksync.io/tx/' + opening.transactionHash };
}

export function noticeCountdown(now = Date.now(), opening = verifiedOpening) {
  const dates = openingDetails(opening);
  if (!dates) return waiting;
  if (now < dates.opened) return 'Scheduled';
  if (now >= dates.closes) return 'Voting period ended';
  const minutes = Math.ceil((dates.closes - now) / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes % 1440 / 60);
  return days + 'd ' + hours + 'h ' + minutes % 60 + 'm remaining';
}

function utcTime(timestamp) {
  const iso = new Date(timestamp).toISOString();
  return `<time datetime="${iso}">${iso.slice(0, 19).replace('T', ' ')} UTC</time>`;
}

export function auroraUpdateView(opening = verifiedOpening) {
  const dates = openingDetails(opening);
  return `<div class="content-page">
    <div class="page-title"><div><p class="eyebrow">Operator choice</p><h2>Proposed Updates</h2></div></div>
    <article class="card">
      <h3>Aurora Passage</h3>
      <p>This proposal covers operator adoption of encrypted messaging and device-to-device chat history transfer. See <a href="/?client=1&amp;view=active-nodes">Active Nodes</a> for each gateway’s production release and separate test build.</p>
      <p><strong>Aurora Covenant release registry</strong><br>CA 0x738Ebf0d99D2a0c92d7A667b825ae8aa771E9e4e · ZKsync Era</p>
      <p><strong>30-day voting period</strong><br>
      ${dates ? `<span id="aurora-notice-countdown">${noticeCountdown(Date.now(), opening)}</span><br>
        Opened ${utcTime(dates.opened)} · Closes ${utcTime(dates.closes)}<br>
        <a data-url-check href="${dates.url}">View the election-opening transaction on ZKsync Explorer</a>` : waiting}</p>
      <p>A successful vote is followed by a seven-day execution delay.</p>
      <p><strong>Test-build preflight</strong><br>${preflightLink}</p>
      <p>The browser test checks the gateway and cryptographic profile. It does not send messages or transfer history. Public delivery with the candidate is pending verification.</p>
      <p><a data-url-check href="${repo}/blob/main/docs/proposals/aurora-passage.md">Read the proposal</a></p>
      <h4>GitHub test results</h4>
      <ul>${evidence.map(([label, url]) => `<li><a data-url-check href="${url}">${label}</a></li>`).join('')}</ul>
      <button type="button" disabled>Install update (Aurora Passage) on my node</button>
    </article>
    <article class="card"><h3>Choosing a node</h3>
      <p>You can choose another compatible node during the trial. New nodes should start with the most recently panel-accepted release. Installation requires governance approval, release verification and an operator’s choice.</p>
    </article></div>`;
}

export function startNoticeClock(element) {
  function update() { element.textContent = noticeCountdown(); }
  update();
  const timer = setInterval(update, 1000 * 30);
  return () => clearInterval(timer);
}
