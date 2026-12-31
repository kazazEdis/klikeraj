import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {JSDOM} from 'jsdom';
import {render} from './memory.mjs';

const read = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const routes = new Set(
  [...read('build/sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)]
    .map((match) => new URL(match[1]).pathname),
);
const english = [...routes].filter((path) => !path.startsWith('/hr/'));
const pairs = english.filter((path) => routes.has('/hr' + path));
const home = new JSDOM(read('build/index.html')).window.document;
const assets = new Set([
  ...Array.from(home.querySelectorAll('script[src]'), (el) => el.src),
  ...Array.from(home.querySelectorAll('link[rel="modulepreload"]'), (el) => el.href),
]);
if (!assets.size || !pairs.length) throw Error('Missing production inputs');
let bytes = 0;
for (const path of assets) {
  if (!path.startsWith('/assets/')) throw Error('Unmeasured script ' + path);
  bytes += gzipSync(readFileSync('build' + path)).length;
}
const index = render(process.cwd());
const current = index === read('MEMORY.md');
const metrics = {
  memoryIntegrity: Number(current),
  indexedNotes: index.split('\n').filter((s) => s.startsWith('- [')).length,
  initialGzipBytes: bytes,
  bilingualPairs: pairs.length,
};
const key = process.argv[2];
if (key && !Object.hasOwn(metrics, key)) throw Error('Unknown metric');
console.log(key ? metrics[key] : JSON.stringify(metrics, null, 2));
