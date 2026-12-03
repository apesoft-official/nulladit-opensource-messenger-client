import {covenantAddress, readAuroraGovernance} from './aurora-governance.js';

// GitHub's creation timestamp for public proposal #130, shared by every client.
const published = Date.parse('2026-12-03T04:55:30Z');
const day = 86_400_000;
const closes = published + 30 * day;

export function noticeCountdown(now = Date.now()) {
  if (now < published) return 'Scheduled';
  if (now >= closes) return 'Notice period ended';
  return remainingMinutes(Math.ceil((closes - now) / 60_000));
}

function remainingMinutes(minutes) {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes % 1440 / 60);
  return days + 'd ' + hours + 'h ' + minutes % 60 + 'm remaining';
}

export function auroraUpdateView() {
  return `<div class="content-page">
    <div class="page-title"><div><p class="eyebrow">Operator choice</p><h2>Proposed Updates</h2></div></div>
    <article class="card">
      <h3>Aurora Passage</h3>
      <p>Software release · CA: no separate address verified.</p>
      <p>Apesoft proposes encrypted messaging and online device-to-device chat history transfer on its Frankfurt node.</p>
      <p><strong>30-day proposal notice</strong><br><span id="aurora-notice-countdown">${noticeCountdown()}</span><br>
      Ends <time datetime="2027-01-02T04:55:30Z">2 January 2027 at 04:55 UTC</time>.</p>
      <p><strong>Aurora Covenant · CA ${covenantAddress}</strong><br>ZKsync Era mainnet · chain ID 324</p>
      <p><strong>On-chain vote</strong><br><span id="aurora-vote-status" role="status">Checking the release election on ZKsync Era.</span></p>
      <dl id="aurora-vote-times" hidden>
        <dt>Vote opened at block time</dt><dd><time id="aurora-vote-open"></time></dd>
        <dt>Vote closes</dt><dd><time id="aurora-vote-close"></time></dd>
        <dt id="aurora-executable-label" hidden>Earliest release-record transaction</dt>
        <dd id="aurora-executable-time" hidden><time id="aurora-executable"></time></dd>
      </dl>
      <p id="aurora-release-record" hidden><a data-url-check href="https://explorer.zksync.io/address/${covenantAddress}">View the recorded release on ZKsync Era</a>. Installers require a verified distribution package.</p>
      <p><strong>Frankfurt trial</strong><br>The isolated pilot is installed. Public delivery with the candidate is pending verification.</p>
      <p><a data-url-check href="https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/130">Read the proposal</a></p>
      <button type="button" disabled>Install update (Aurora Passage) on my node</button>
    </article>
    <article class="card"><h3>Choosing a node</h3>
      <p>You can choose another compatible node during the trial. New nodes should start with the most recently panel-accepted release. Approval during this notice period does not install Aurora Passage on another operator’s node.</p>
    </article></div>`;
}

export function startNoticeClock(element) {
  function update() { element.textContent = noticeCountdown(); }
  update();
  const timer = setInterval(update, 1000 * 30);
  return () => clearInterval(timer);
}

const labels = {
  unopened: 'Awaiting a verified election for this release.',
  voting: 'Voting is open.',
  'not-approved': 'Voting ended. The election contract does not report approval.',
  waiting: 'Vote approved. The seven-day execution delay is running.',
  'awaiting-record': 'The execution delay ended. Awaiting a verified, finalized Aurora Covenant release record.',
  recorded: 'The exact Aurora Passage release is recorded and finalized.',
};

function setTimestamp(element, unixSeconds) {
  if (unixSeconds === undefined) return;
  const iso = new Date(unixSeconds * 1000).toISOString();
  element.dateTime = iso;
  element.textContent = iso.slice(0, 19).replace('T', ' ') + ' UTC';
}

export function renderAuroraGovernance(root, status, state) {
  const lookup = id => root.getElementById(id);
  const hasExecutionTime = state?.executable !== undefined;
  lookup('aurora-vote-times').hidden = state?.opened === undefined;
  lookup('aurora-executable-label').hidden = !hasExecutionTime;
  lookup('aurora-executable-time').hidden = !hasExecutionTime;
  lookup('aurora-release-record').hidden = state?.phase !== 'recorded';
  if (!state) {
    status.textContent = 'Unable to verify the election on ZKsync Era. Retrying.';
    return;
  }
  setTimestamp(lookup('aurora-vote-open'), state.opened);
  setTimestamp(lookup('aurora-vote-close'), state.closes);
  setTimestamp(lookup('aurora-executable'), state.executable);
  const chainTime = new Date(state.chainTime * 1000).toISOString().slice(0, 19).replace('T', ' ');
  const deadline = state.phase === 'voting' ? state.closes : state.phase === 'waiting' ? state.executable : undefined;
  const remaining = deadline === undefined ? '' : ' ' + remainingMinutes(Math.ceil((deadline - state.chainTime) / 60)) + '.';
  status.textContent = labels[state.phase] + remaining + ' Checked at block ' + state.block + ' (' + chainTime + ' UTC).';
}

export function startAuroraGovernance(root, status) {
  const controller = new AbortController();
  let timer;
  async function update() {
    try {
      const state = await readAuroraGovernance(controller.signal);
      if (!controller.signal.aborted) renderAuroraGovernance(root, status, state);
    } catch {
      if (!controller.signal.aborted) renderAuroraGovernance(root, status);
    } finally {
      if (!controller.signal.aborted) timer = setTimeout(update, 30_000);
    }
  }
  void update();
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}
