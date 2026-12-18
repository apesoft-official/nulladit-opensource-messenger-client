// Run after npm run build with the Playwright version used by browser-checks.
// No requests leave the fixture, including on the backup when the primary is down.
import assert from 'node:assert/strict';
import { resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const root = resolve('dist');
const primary = 'https://nulladit.org';
const backup = 'https://nulladit-opensource.pages.dev';
const browser = await chromium.launch();
const invalid = [
  'http://nulladit.org', 'http://nulladit-opensource.pages.dev',
  'https://nulladit.org.example', backup + '.example', backup + ':8443',
  'https://preview.nulladit-opensource.pages.dev', 'https://nulladit-opensource-2.pages.dev',
  'https://apesoft-official.github.io', 'https://github.dev',
];

async function check(site, allowed, missingPolicy = false) {
  const page = await browser.newPage({viewport: {width: 360, height: 740}, serviceWorkers: 'block'});
  page.setDefaultTimeout(5000);
  const external = [], warnings = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', async dialog => { warnings.push(dialog.message()); await dialog.dismiss(); });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== site) {
      external.push(url.origin);
      return route.abort();
    }
    if (missingPolicy && url.pathname === '/src/site-origin.js') return route.abort();
    const path = resolve(root, url.pathname.slice(1) + (url.pathname.endsWith('/') ? 'index.html' : ''));
    return path.startsWith(root + sep) ? route.fulfill({path}) : route.abort();
  });
  try {
    const start = site + '/?origin=' + encodeURIComponent(backup) + '#https://nulladit.org';
    await page.goto(start);
    const link = page.locator('.chat-now'), dialog = page.locator('#destination-dialog');
    const checkDialog = async destination => {
      await dialog.waitFor();
      assert.equal(await page.locator('#current-site').textContent(), site);
      assert.equal(await page.locator('#destination-address').textContent(), destination);
      assert.equal(await page.locator('#destination-continue').getAttribute('href'), destination);
    };
    for (const button of ['left','middle']) {
      await link.click({button});
      if (!allowed) {
        assert.equal(await dialog.isVisible(), false);
        assert.match(warnings.at(-1), /could not verify/);
      } else {
        await checkDialog(site + '/?client=1');
        await page.getByRole('button', {name:'Cancel', exact:true}).click();
      }
      assert.equal(page.url(), start);
    }
    if (!allowed) {
      assert.equal(warnings.length, 2);
      if (!missingPolicy) {
        await page.goto(site + '/?client=1');
        await page.getByText(/Unrecognized NULLADIT website/).waitFor();
        assert.equal(await page.locator('#wallet-choice').count(), 0);
      }
    } else {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.equal(await page.locator('#landing-header a').evaluate(link => link.href), site + '/');
      await link.press('Enter');
      await checkDialog(site + '/?client=1');
      await page.locator('#destination-continue').click();
      await page.locator('#wallet-choice').waitFor();
      assert.equal(page.url(), site + '/?client=1');
      assert.equal(await page.locator('.brand-home').getAttribute('href'), site + '/');
      if (site === backup) assert.ok((await page.locator('.auth-card').innerText()).includes(backup));
      await page.locator('#app').evaluate(app => {
        const anchor = document.createElement('a');
        anchor.textContent = 'Fixture evidence';
        anchor.href = 'https://example.invalid/evidence';
        anchor.setAttribute('data-url-check','');
        app.prepend(anchor);
      });
      await page.getByText('Fixture evidence').evaluate(link => link.click());
      await checkDialog('https://example.invalid/evidence');
      await page.keyboard.press('Escape');
      await page.locator('.brand-home').click();
      await page.waitForURL(site + '/');
      await page.goto(site + '/encryption/');
      await page.locator('header a').first().click();
      assert.equal(page.url(), site + '/');
      assert.deepEqual(warnings, []);
    }
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

try {
  for (const site of [primary, backup]) await check(site, true);
  for (const site of invalid) await check(site, false);
  await check(backup, false, true);
  console.log('Verified two official addresses, nine rejected origins and a missing policy module.');
} finally {
  await browser.close();
}
