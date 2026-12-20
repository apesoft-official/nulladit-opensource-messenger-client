import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const dist = new URL('../dist/', import.meta.url);
const homepage = 'https://nulladit.org/';
const read = (file) => readFile(new URL(file, dist), 'utf8');

test('public discovery endpoints are built and identify the canonical site', async () => {
  const [html, headers, robots, sitemap] = await Promise.all(
    ['index.html', '_headers', 'robots.txt', 'sitemap.xml'].map(read),
  );
  assert.doesNotMatch(headers, /X-Robots-Tag:.*(?:noindex|nofollow)/i);
  assert.doesNotMatch(robots, /^Disallow:\s*\/\s*$/im);
  assert.ok(robots.includes(`Sitemap: ${homepage}sitemap.xml`));
  assert.ok(html.includes(`<link rel="canonical" href="${homepage}">`));
  assert.equal(html.match(/<title>([^<]*)<\/title>/)?.[1], 'nulladit.');
  assert.match(html, /<meta name="description" content="[^"]+">/);
  const [, structuredData] = html.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/);
  const website = JSON.parse(structuredData);
  assert.equal(website.url, homepage);
  assert.equal(website.name, 'nulladit.');

  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((entry) => new URL(entry[1]));
  assert.ok(urls.some((url) => url.href === homepage));
  for (const url of urls) {
    assert.equal(url.origin, new URL(homepage).origin);
    assert.equal(url.search + url.hash, '');
    await access(new URL(url.pathname.slice(1) || 'index.html', dist));
  }
});

test('the plain-text index lists the public repositories and every homepage research entry', async () => {
  const [html, index] = await Promise.all(['index.html', 'llms.txt'].map(read));
  assert.match(index, /^# NULLADIT\n/);
  assert.match(html, /href="\/llms\.txt"/);
  const [, sourceList] = html.match(/<h2>Public source<\/h2><ul>([\s\S]+?)<\/ul>/);
  const [, researchList] = html.match(/<h2 id="research">Research<\/h2><ul>([\s\S]+?)<\/ul>/);
  for (const [, url] of sourceList.matchAll(/href="(https:\/\/github\.com\/[^\"]+)"/g)) {
    assert.ok(index.includes(`(${url})`), `Missing repository ${url}`);
  }
  for (const [, name, url] of researchList.matchAll(/<strong>([^<]+)<\/strong>[^<]*<a href="([^"]+)"/g)) {
    assert.ok(index.includes(`[${name}](${url})`), `Missing research entry ${name}`);
  }
});

test('3Gold remains discoverable with its canonical research reference', async () => {
  const [html, index] = await Promise.all(['index.html', 'llms.txt'].map(read));
  const source = 'https://github.com/apesoft-official/nulladit-pelavium/blob/main/research/N3GPTC/README.md';
  const name = "Nulladit's 3Gold Pelavium Traffic Standard (N3GPTC)";
  const section = html.match(/<li id="n3gptc">([^]*?)<\/li>/)?.[1] ?? '';
  assert.ok(section.includes('<strong>' + name + '</strong>'));
  assert.ok(section.includes('href="' + source + '"'));
  assert.ok(index.includes('[' + name + '](' + source + ')'));
});

test('the official homepage is the first destination and has one consistent search description', async () => {
  const [html, index, readme] = await Promise.all([
    read('index.html'), read('llms.txt'), readFile(new URL('../README.md', import.meta.url), 'utf8'),
  ]);
  for (const document of [readme, index]) {
    assert.equal(document.match(/\[[^\]]+\]\(([^)]+)\)/)?.[1], homepage);
  }
  const head = html.split('</head>')[0];
  const descriptions = head.match(/<meta\b[^>]*\bname=["']description["'][^>]*>/gi) ?? [];
  assert.equal(descriptions.length, 1);
  const description = descriptions[0].match(/content="([^"]+)"/)?.[1];
  assert.match(description, /\bnulladit\.org\b/i);
  assert.match(description, /\bofficial\b/i);
  assert.equal(head.match(/<link rel="canonical"/g)?.length, 1);
  const site = JSON.parse(head.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1]);
  assert.ok(site.alternateName.includes('Nulladit.org'));
  assert.equal(site.description, description);
  assert.ok(head.includes(`<meta property="og:url" content="${homepage}">`));
  assert.ok(head.includes(`<meta property="og:description" content="${description}">`));
  assert.ok(head.includes(`<meta property="og:image" content="${homepage}nulladit-loon.png">`));
  await access(new URL('nulladit-loon.png', dist));
});

test('the public encryption guide separates gateway support from the standard client', async () => {
  const [html, guide, index, sitemap, provider] = await Promise.all(
    ['index.html', 'encryption/index.html', 'llms.txt', 'sitemap.xml', 'src/aurora-provider.js'].map(read),
  );
  const canonical = homepage + 'encryption/';
  assert.ok(html.includes('href="/encryption/"'));
  assert.ok(html.includes('href="https://nulladit.org/">Nulladit.org</a>'));
  assert.ok(index.includes('(' + canonical + ')'));
  assert.ok(sitemap.includes('<loc>' + canonical + '</loc>'));
  assert.ok(guide.includes('<link rel="canonical" href="' + canonical + '">'));
  assert.ok(guide.includes('href="/?client=1&amp;view=active-nodes"'));
  assert.match(guide, /Message encryption unknown/);
  // Any change in the shipped provider requires a new review of the public claims.
  assert.match(provider, /^export default null;/m, 'Review the standard client encryption guide');
  for (const page of [html, guide]) {
    assert.doesNotMatch(page, /<meta[^>]+(?:noindex|nosnippet)/i);
    const descriptions = [...page.matchAll(/<meta name="description" content="([^"]+)">/gi)];
    assert.equal(descriptions.length, 1);
    assert.match(descriptions[0][1], /Classical v1/);
  }
  const visible = page => page.split('<body>')[1].split('</main>')[0].replace(/<[^>]*>/g, '');
  for (const text of [visible(html), visible(guide), index.split('## Public research')[0]]) {
    assert.doesNotMatch(text, /SFO3|4b696f5e967b0f83|San Francisco/i);
    assert.match(text, /Active Nodes/i);
    assert.match(text, /Classical v1/);
  }
});

test('discovery distinguishes the hosted beta from the source build and covers unlabeled history', async () => {
  const [home, guide, index, badges] = await Promise.all(
    ['index.html', 'encryption/index.html', 'llms.txt', 'src/message-badge.js'].map(read),
  );
  const evidence = 'https://github.com/apesoft-official/nulladit-opensource-messenger-client/blob/eb5dcf947213430a359f0b6dbb3f5bf143738f0d/docs/active-nodes.md#browser-build-and-message-evidence';
  for (const page of [home, guide, index]) {
    assert.ok(page.includes(evidence));
    const text = page.replace(/<[^>]*>/g, '');
    assert.match(text, /hosted beta includes Aurora Passage/i);
    assert.match(text, /default source build uses Classical v1/);
    assert.match(text, /unconfirmed/i);
    assert.doesNotMatch(text, /check the label (?:beside your|on each) message/i);
  }
  assert.match(guide, /Aurora history can show just the sender and text/);
  assert.ok(guide.includes(evidence.split('#')[0] + '#history-display-check'));
  const icons = Array.from(badges.matchAll(/\['([^']+)', '([^'·]+).*?'\]/gu));
  assert.equal(icons.length, 3);
  for (const [, symbol, name] of icons) {
    assert.ok(guide.includes(symbol + '</span> ' + name.trim() + '</dt>'));
  }
  assert.equal(guide.match(/<dt>/g)?.length, 3);
});
