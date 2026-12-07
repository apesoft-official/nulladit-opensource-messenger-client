import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { chromium } from 'playwright';

const home = 'http://127.0.0.1:4173';
const primary = 'https://sfo3.nulladit.org';
const alternate = 'https://alternate.gateway.test';
const browser = await chromium.launch({executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH});
try {
  const page = await browser.newPage();
  const builtConfig = await page.request.get(home + '/nulladit-config.js');
  assert.equal(builtConfig.ok(), true);
  const build = {window:{}};
  runInNewContext(await builtConfig.text(), build);
  assert.equal(build.window.NULLADIT_CONFIG.nodeUrl, primary);
  assert.equal(build.window.NULLADIT_CONFIG.bootstrapOrigins[0], primary);
  let alternatives = [alternate];
  let alternateOnline = true;
  const healthRequests = [];
  await page.route(home + '/nulladit-config.js', route => route.fulfill({
    contentType: 'text/javascript',
    body: 'window.NULLADIT_CONFIG = ' + JSON.stringify({
      nodeUrl: primary, bootstrapOrigins: [], fallbackGateways: alternatives
    })
  }));
  const serveHealth = async route => {
    const url = new URL(route.request().url());
    assert.equal(url.pathname, '/health');
    healthRequests.push(url.origin);
    await route.fulfill({
      status: url.origin === alternate && !alternateOnline ? 503 : 200,
      headers: { 'Access-Control-Allow-Origin': home },
      json: { service: 'NULLADIT', status: 'experimental-local-preview' }
    });
  };
  await page.route(primary + '/**', serveHealth);
  await page.route(alternate + '/**', serveHealth);
  const choices = page.getByRole('combobox', { name: 'Messaging gateway' });
  const originInUse = async () => {
    await page.locator('#connect-and-authenticate').waitFor();
    return page.evaluate(async () => (await import('/src/session-auth.js')).nodeBase().origin);
  };

  await page.goto(home);
  await page.getByText('Default messaging gateway · San Francisco (SFO3) · sfo3.nulladit.org', {exact:true}).waitFor();
  assert.deepEqual(healthRequests, []);
  const link = await page.getByRole('link', {name:/Chat now/i}).getAttribute('href');
  await page.goto(new URL(link, home).href);
  await choices.getByRole('option', {name:'Default · San Francisco (SFO3) · sfo3.nulladit.org'}).waitFor({state:'attached'});
  assert.equal(await originInUse(), primary);
  assert.deepEqual(healthRequests.splice(0), [primary]);

  await choices.selectOption(alternate);
  await page.waitForFunction(origin => window.NULLADIT_CONFIG?.nodeUrl === origin, alternate);
  assert.equal(await originInUse(), alternate);
  await page.reload();
  assert.equal(await originInUse(), alternate);
  assert.deepEqual(healthRequests.splice(0), [alternate, alternate]);

  await page.goto(home);
  await page.getByText('Your saved choice applies when you open the messenger.', {exact:false}).waitFor();
  assert.deepEqual(healthRequests, []);
  alternateOnline = false;
  await page.goto(new URL(link, home).href);
  await page.getByText('The selected messaging gateway is unavailable.', {exact:false}).first().waitFor();
  assert.equal(await page.locator('#connect-and-authenticate').count(), 0);
  assert.deepEqual(healthRequests.splice(0), [alternate]);

  alternatives = [];
  await page.reload();
  await choices.waitFor();
  assert.equal(await choices.inputValue(), alternate);
  assert.equal(await page.locator('#connect-and-authenticate').count(), 0);
  assert.deepEqual(healthRequests, []);
  await choices.selectOption('');
  assert.equal(await originInUse(), primary);
  assert.equal(await page.evaluate(() => localStorage.getItem('nulladit:gateway-choice:v1')), null);
  await page.getByText('Messaging gateway · San Francisco (SFO3) · sfo3.nulladit.org', {exact:true}).waitFor();
  console.log('Default, manual selection, reload, outage, withdrawn gateway and reset passed.');
} finally {
  await browser.close();
}
