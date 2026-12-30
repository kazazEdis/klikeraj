import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const site = 'https://klikeraj.com';
const pages = [
  ...fs
    .readFileSync('build/sitemap.xml', 'utf8')
    .matchAll(/<loc>(.*?)<\/loc>/g),
].map((m) => new URL(m[1]).pathname);
const titles = new Set(),
  descs = new Set(),
  paths = new Map();
for (const path of pages) {
  const url = site + path;
  const doc = new JSDOM(
    fs.readFileSync('build' + path + 'index.html', 'utf8'),
    {url},
  ).window.document;
  assert.equal(doc.querySelector('link[rel=canonical]').href, url);
  const alternate = doc.querySelector('link[type="text/markdown"]');
  assert.equal(alternate.href, url + 'index.md');
  const markdown = fs.readFileSync('build' + path + 'index.md', 'utf8');
  assert.ok(markdown.includes('url: ' + url + '\n'));
  assert.ok(
    markdown.includes(
      '# ' + doc.querySelector('h1').textContent.trim().replace(/\s+/g, ' '),
    ),
  );
  assert.doesNotMatch(markdown, /#team=|#tag=|<script|access_token/);
  const lang = doc.documentElement.lang;
  assert.ok(
    doc.querySelector('meta[name=robots]').content.startsWith('index,'),
  );
  assert.equal(doc.querySelector('meta[property="og:url"]').content, url);
  if (path === '/hr/')
    assert.match(doc.querySelector('#intro').textContent, /Broji bodove/);
  const en = lang === 'hr' ? path.slice(3) : path;
  for (const [code, rel] of Object.entries({
    en,
    hr: '/hr' + en,
    'x-default': en,
  }))
    assert.equal(
      doc.querySelector('link[hreflang="' + code + '"]').href,
      site + rel,
    );
  assert.equal(
    JSON.parse(
      doc.querySelector('script[type="application/ld+json"]').textContent,
    )['@graph'][1].url,
    url,
  );
  assert.equal(doc.querySelectorAll('h1').length, 1, path);
  titles.add(doc.title);
  descs.add(doc.querySelector('[name=description]').content);
  for (const link of doc.querySelectorAll('a[download]')) {
    assert.equal(link.origin, site);
    assert.match(link.pathname, /^\/downloads\/[a-z-]+\.(xlsx|csv)$/);
    const file = fs.readFileSync('build' + link.pathname);
    if (link.pathname.endsWith('.csv'))
      assert.match(file.toString(), /^Tag,Model,Serial\n/);
    else assert.equal(file.subarray(0, 2).toString(), 'PK');
  }
  paths.set(
    path,
    [...doc.links]
      .filter((l) => l.origin === site && !l.hasAttribute('download'))
      .map((l) => l.pathname),
  );
}
const seen = new Set(['/']);
const depth = new Map([['/', 0]]);
for (const page of seen) {
  for (const child of paths.get(page)) {
    if (!pages.includes(child)) throw Error(child + ' on ' + page);
    if (!seen.has(child)) depth.set(child, depth.get(page) + 1);
    seen.add(child);
  }
}
assert.equal(titles.size, pages.length);
assert.equal(descs.size, pages.length);
assert.equal(seen.size, pages.length);
assert.ok(Math.max(...depth.values()) <= 3);
assert.ok(fs.readFileSync('build/404.html', 'utf8').includes('noindex'));
for (const match of fs
  .readFileSync('build/llms.txt', 'utf8')
  .matchAll(/\((https:[^)]+)\)/g)) {
  const url = new URL(match[1]);
  assert.equal(url.origin, site);
  assert.ok(seen.has(url.pathname.replace(/index\.md$/, '')));
}
console.log(pages.length, 'unique pages verified');

const redirects = fs.readFileSync('build/_redirects', 'utf8').split('\n');
for (const prefix of ['/', '/hr/']) {
  const canonical = prefix + 'inventory-tracker/';
  assert.ok(seen.has(canonical));
  for (const suffix of ['', '/', '/index.html']) {
    const old = prefix + 'equipment' + suffix;
    assert.ok(!seen.has(old));
    assert.ok(redirects.includes(old + ' ' + canonical + ' 301'));
  }
}
