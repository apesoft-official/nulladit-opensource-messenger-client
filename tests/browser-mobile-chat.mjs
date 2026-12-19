// npm run build, then run with the same Playwright dependency as browser-checks.
import assert from 'node:assert/strict';
import { resolve, sep } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const engine = process.env.NULLADIT_TEST_BROWSER ?? 'chromium';
const browser = await { chromium, firefox, webkit }[engine].launch();
const dist = resolve('dist');
const widths = [[320, 568], [375, 667], [390, 844], [393, 852], [430, 932]];
const page = await browser.newPage({ viewport: {width: 393, height: 658},
  isMobile: engine !== 'firefox', hasTouch: true, reducedMotion: 'reduce' });
const frame = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

// Serve only the built app to a disposable origin. No wallets, gateway or live data.
await page.route('**/*', route => {
  const url = new URL(route.request().url());
  if (url.origin !== 'https://layout.test') return route.abort();
  const path = resolve(dist, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
  return path.startsWith(dist + sep) ? route.fulfill({ path }) : route.abort();
});

async function render(snapshot) {
  await page.evaluate(async snapshot => {
    const { accountSnapshotView } = await import('/src/account-snapshot.js');
    const { messengerView } = await import('/src/messenger.js');
    const { paintNicknames } = await import('/src/contact-nicknames.js');
    const peer = 'sample-loon-1234', wallet = '0x' + '1'.repeat(40);
    const state = { tab: 'messages', identity: 'demo', session: 'fixture', wallet,
      walletOnly: Boolean(snapshot), sessionWallet: wallet, sessionExpires: Date.now() / 1000 + 300,
      accountSnapshot: { token: 'fixture', contacts: [{identity: peer}],
        encryptedMessages: Array.from({length: 120}, () => ({sender: peer})) } };
    if (snapshot === 'send-only') {
      state.accountSnapshot.sendAuthorization = 'wallet-chat-session-v1';
      Object.assign(state.accountSnapshot.contacts[0], {mutual: true, encryption_public: btoa('x'.repeat(32))});
    }
    const origin = new URL(window.NULLADIT_CONFIG.nodeUrl).origin;
    localStorage.setItem('nulladit:verified-contacts:v1:' + origin + ':324:' + wallet + ':demo',
      JSON.stringify([[peer, btoa('x'.repeat(32))]]));
    localStorage.setItem('nulladit:nickname:v1:' + JSON.stringify([origin, 324, wallet, 'demo', peer]), 'Lake friend');
    const view = snapshot ? accountSnapshotView : messengerView;
    document.querySelector('#app').innerHTML = '<div class="console-shell has-audio-grid"><aside class="console-sidebar">NULLADIT</aside>' +
      '<main class="console-main"><div class="top-strip">Network session active</div>' + view(state, String) + '</main></div>';
    paintNicknames(state, origin);
    document.querySelector('#chat-history-status').textContent = 'The connected node does not report Aurora Passage history transfer.';
    if (!snapshot) {
      const { messageBadge } = await import("/src/message-badge.js");
      const body = document.querySelector('.chat-body');
      for (let i = 0; i < 120; i++) {
        const message = document.createElement('div');
        message.className = i % 2 ? 'message mine' : 'message';
        message.innerHTML = '<div class="bubble"></div><div class="receipt">Via Apesoft gateway · Era block 1234</div>';
        message.firstChild.textContent = i < 2 ? 'hi' : i === 6 ? 'x'.repeat(500) :
          ['The lake is perfectly still.', 'Can you hear the loons?', 'Yes, just across the water.', 'I’ll meet you at the dock.'][i % 4];
        message.firstChild.insertAdjacentHTML('afterbegin', messageBadge('classical-v1'));
        body.append(message);
      }
    }
  }, snapshot);
}

async function measure(label, desktop = false) {
  // Viewport changes, the browser's focus scroll and container layout settle in separate frames.
  await frame();
  await frame();
  const result = await page.evaluate(() => {
    const panel = document.querySelector('.chat-panel'), body = panel.querySelector('.chat-body');
    const head = panel.firstElementChild, foot = panel.lastElementChild;
    for (const bubble of [...body.querySelectorAll(".bubble")].slice(0, 2)) {
      const icon = bubble.querySelector(".message-encryption").getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(bubble.lastChild);
      if (!icon.width || icon.right > range.getBoundingClientRect().left) throw Error("Encryption badge overlaps text");
    }
    const rect = el => el.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport.offsetTop, bottom = top + viewport.height;
    const visible = Math.min(rect(body).bottom, bottom) - Math.max(top, rect(body).top);
    const overflow = [document.documentElement, panel, head, body, foot, ...body.querySelectorAll('.bubble')]
      .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName);
    const pageY = scrollY, footerY = rect(foot).top;
    const bottomGap = body.scrollHeight - body.scrollTop - body.clientHeight;
    body.scrollTop = 0;
    const first = rect(body.firstElementChild).top >= rect(body).top - 1;
    body.scrollTop = body.scrollHeight;
    const last = rect(body.lastElementChild).bottom <= rect(body).bottom + 1;
    const fits = body.scrollHeight <= body.clientHeight + 1;
    const compact = body.querySelector('.bubble[role="status"]') !== null;
    return { bottomGap, height: viewport.height, visible: Math.round(visible), percent: +(visible * 100 / viewport.height).toFixed(1),
      overflow, independent: first && last && ((compact && fits) || body.scrollTop > 0) && pageY === scrollY && footerY === rect(foot).top,
      separate: rect(head).bottom <= rect(body).top + 1 && rect(body).bottom <= rect(foot).top + 1,
      controls: rect(foot).bottom <= bottom + 1 && rect(head).top >= top - 1 &&
        [...foot.querySelectorAll('input,button')].every(el => rect(el).bottom <= bottom + 1 && rect(el).top >= rect(body).bottom - 1) };
  });
  console.log(engine, label, JSON.stringify(result));
  assert.ok(result.percent >= 50 && result.independent && result.separate && result.controls && !result.overflow.length, label);
  if (label.endsWith('-keyboard')) assert.ok(result.bottomGap <= 2, 'Keep the latest message visible when typing');
  if (desktop) assert.ok(await page.evaluate(() => document.querySelector('.contact-panel').getBoundingClientRect().right <=
    document.querySelector('.chat-panel').getBoundingClientRect().left));
}

async function openChat() {
  await page.locator('.message-layout .contact').click();
  await frame();
}
try {
  await page.goto('https://layout.test/?client=1');
  await page.locator('.auth-page').waitFor({timeout: 10000});
  for (const snapshot of [true, false, 'send-only']) {
    await render(snapshot);
    const name = snapshot === 'send-only' ? snapshot : snapshot ? 'encrypted' : 'composer';
    assert.equal(await page.locator('.chat-body .bubble').count(), snapshot ? 1 : 120);
    assert.equal(await page.locator('.composer').count(), snapshot === true ? 0 : 1);
    if (snapshot) {
      const summary = page.locator('.chat-body .bubble[role="status"]');
      assert.match(await summary.textContent(), /120 encrypted messages from sample-loon-1234\. Use the original device to read them\./);
      assert.equal(await summary.getByRole('img', {name:'Message encryption unknown'}).count(), 1);
    }
    for (const [w,h] of widths) {
      for (const [width,height] of [[w,h], [h,w]]) {
        await page.setViewportSize({width, height});
        await openChat();
        const label = name + '-' + width + 'x' + height;
        await measure(label);
        if (snapshot !== true) {
          await page.locator('.composer input').fill('Test draft');
          await page.setViewportSize({width, height: Math.floor(height * .52)});
          await measure(label + '-keyboard');
          assert.equal(await page.locator('.composer input').inputValue(), 'Test draft');
          await page.locator('.composer input').blur();
        }
      }
    }
    await page.setViewportSize({width: 393, height: 658});
    await openChat();
    await measure(name + '-toolbar');
    if (snapshot !== true) {
      // A keyboard can shrink and pan only the visual viewport on mobile Safari.
      await page.locator('.composer input').focus();
      await page.evaluate(() => {
        Object.defineProperties(visualViewport, {
          height: { configurable: true, value: 338 },
          offsetTop: { configurable: true, value: 60 },
        });
        visualViewport.dispatchEvent(new Event('resize'));
      });
      await measure('visual-keyboard');
      await page.evaluate(() => {
        delete visualViewport.height;
        delete visualViewport.offsetTop;
        visualViewport.dispatchEvent(new Event('resize'));
      });
      await measure('visual-keyboard-dismissed');
      await page.locator('.composer input').blur();
    }
    assert.equal(await page.locator('.chat-panel details[open]').count(), 0);
    await page.locator('.chat-history-transfer summary').click();
    assert.ok(await page.getByRole('button', {name: 'Merge chat history to another device'}).isVisible());
    assert.ok(await page.locator('#chat-history-status').isVisible());
    if (snapshot) {
      await measure(name + '-history');
      await page.locator('.device-key-info summary').click();
      assert.match(await page.locator('.device-key-info p').innerText(), /A matching local key has not been verified/);
    }
    await measure(name + '-expanded');
    await page.setViewportSize({width: 1440, height: 900});
    await page.evaluate(() => { window.scrollTo(0,0); for (const d of document.querySelectorAll('details')) d.open = false; });
    await measure(name + '-desktop', true);
  }
} finally {
  await browser.close();
}
