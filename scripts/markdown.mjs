import {appendFileSync, readFileSync, writeFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

// Only render the static main content of sitemap pages. Never execute app scripts.
const sitemap = readFileSync('build/sitemap.xml', 'utf8');
const headers = [];
for (const [, url] of sitemap.matchAll(/<loc>(.*?)<\/loc>/g)) {
  const path = new URL(url).pathname;
  const doc = new JSDOM(readFileSync('build' + path + 'index.html', 'utf8'), {
    url,
  }).window.document;
  const main = doc.querySelector('main');
  const text = (node) => node.textContent.replace(/\s+/g, ' ').trim();
  const link = (a) => '[' + text(a) + '](' + a.href + ')';
  const sections = [
    '---',
    'title: ' + JSON.stringify(doc.title.trim()),
    'url: ' + url,
    'language: ' + doc.documentElement.lang,
    '---',
    '',
  ];
  main.querySelectorAll('script,style,noscript').forEach((n) => n.remove());
  for (const node of main.children) {
    if (node.matches('nav'))
      sections.push(
        [...node.querySelectorAll('a')].map((a) => '- ' + link(a)).join('\n'),
      );
    else if (node.matches('a')) sections.push(link(node));
    else {
      for (const a of node.querySelectorAll('a')) a.replaceWith(link(a));
      const prefix =
        {H1: '# ', H2: '## ', H3: '### ', ASIDE: '> '}[node.tagName] ?? '';
      sections.push(prefix + text(node));
    }
    sections.push('');
  }
  const links = [...doc.querySelectorAll('footer a')].filter(
    (a) =>
      !a.closest('[lang]') ||
      a.closest('[lang]').lang === doc.documentElement.lang,
  );
  sections.push(...links.map((a) => '- ' + link(a)), '');
  writeFileSync('build' + path + 'index.md', sections.join('\n'));
  headers.push(
    path + 'index.md',
    '  Content-Type: text/markdown; charset=utf-8',
    '  X-Robots-Tag: noindex',
    '  Link: <' + url + '>; rel="canonical"',
    '',
  );
}
appendFileSync('build/_headers', '\n' + headers.join('\n'));

// A public build marker lets IndexNow wait for the Pages deployment.
if (process.env.CF_PAGES_COMMIT_SHA)
  writeFileSync('build/search-revision.txt', process.env.CF_PAGES_COMMIT_SHA);
