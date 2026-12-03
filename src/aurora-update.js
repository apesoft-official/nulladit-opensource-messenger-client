// GitHub's creation timestamp for public proposal #130, shared by every client.
const published = Date.parse('2026-12-03T04:55:30Z');
const day = 86_400_000;
const closes = published + 30 * day;

export function noticeCountdown(now = Date.now()) {
  if (now < published) return 'Scheduled';
  if (now >= closes) return 'Notice period ended';
  const minutes = Math.ceil((closes - now) / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes % 1440 / 60);
  return days + 'd ' + hours + 'h ' + minutes % 60 + 'm remaining';
}

export function auroraUpdateView() {
  return `<div class="content-page">
    <div class="page-title"><div><p class="eyebrow">Operator choice</p><h2>Proposed Updates</h2></div></div>
    <article class="card">
      <h3>Aurora Passage</h3>
      <p>Apesoft proposes encrypted messaging and online device-to-device chat history transfer on its Frankfurt node.</p>
      <p><strong>30-day proposal notice</strong><br><span id="aurora-notice-countdown">${noticeCountdown()}</span><br>
      Ends <time datetime="2027-01-02T04:55:30Z">2 January 2027 at 04:55 UTC</time>.</p>
      <p><strong>On-chain vote</strong><br>Awaiting a verified election for this release. The election contract reported zero elections at ZKsync Era block 73,192,009.</p>
      <p><strong>Frankfurt trial</strong><br>The isolated pilot is installed. Public delivery with the candidate is pending verification.</p>
      <p><a data-url-check href="https://github.com/apesoft-official/nulladit-opensource-messenger-client/pull/130">Read the proposal</a></p>
      <button type="button" disabled>Install update (Aurora Covenant) on my node</button>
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
