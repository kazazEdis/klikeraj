import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {transformWithOxc, type Plugin} from 'vite';

// The localized homepage reuses the main Vite entry and is emitted below.
const sitemap = readFileSync('public/sitemap.xml', 'utf8');
export const pages = Array.from(
  sitemap.matchAll(/<loc>([^<]+)<\/loc>/g),
  (match) => new URL(match[1]).pathname,
).filter((path) => path !== '/hr/');

function localize(home: string) {
  const croatian = home
    .replace('<html lang="en"', '<html lang="hr"')
    .replace(
      /<title>.*?<\/title>/s,
      '<title>Besplatni online brojač | Klikeraj</title>',
    )
    .replace(
      'rel="canonical" href="https://klikeraj.com/"',
      'rel="canonical" href="https://klikeraj.com/hr/"',
    )
    .replace(
      'property="og:url" content="https://klikeraj.com/"',
      'property="og:url" content="https://klikeraj.com/hr/"',
    )
    .replace(
      'Klikeraj – Free online tally counter',
      'Klikeraj – Besplatni online brojač',
    )
    .replace(
      /name="description"\s+content="[^"]+"/,
      'name="description" content="Broji ponavljanja, zadatke, bodove i zalihe. Postavi ciljeve, koristi brojač bez interneta i izvezi rezultate u CSV bez prijave."',
    )
    .replace(
      'Keep multiple counts, set goals and export results on your phone or computer.',
      'Koristi više brojača, postavi ciljeve i izvezi rezultate na mobitelu ili računalu.',
    )
    .replace(
      '"url": "https://klikeraj.com/"',
      '"url": "https://klikeraj.com/hr/"',
    )
    .replace('Free online tally counter</h1>', 'Besplatni online brojač</h1>')
    .replace(
      'Count multiple things at once with Klikeraj.',
      'Broji više stvari odjednom uz Klikeraj.',
    )
    .replace(
      'Enable JavaScript to use the counters.',
      'Omogući JavaScript za korištenje brojača.',
    );

  return croatian;
}

export function offline(): Plugin {
  return {
    name: 'klikeraj-offline',
    apply: 'build',
    async writeBundle(options, bundle) {
      const dir = options.dir;
      if (!dir) {
        throw new Error('Expected a static output directory');
      }
      mkdirSync(join(dir, 'hr'), {recursive: true});
      const home = readFileSync(join(dir, 'index.html'), 'utf8');
      writeFileSync(join(dir, 'hr/index.html'), localize(home));

      const paths = [
        ...pages,
        '/hr/',
        '/fonts.css',
        '/fonts/inter-latin-wght-normal.woff2',
        '/fonts/inter-latin-ext-wght-normal.woff2',
        '/guide.css',
        '/favicon.svg',
        '/manifest.json',
        '/icon-192.png',
        '/icon-512.png',
        ...Object.keys(bundle)
          .filter((file) => file.startsWith('assets/'))
          .map((file) => '/' + file),
      ];
      const revision = createHash('sha256');
      for (const url of paths) {
        const file = url.endsWith('/') ? url + 'index.html' : url;
        revision.update(file).update(readFileSync(join(dir, file)));
      }
      const filename = 'scripts/worker.ts';
      const worker = await transformWithOxc(
        readFileSync(filename, 'utf8'),
        filename,
      );
      revision.update(worker.code);
      const cacheName = 'klikeraj-' + revision.digest('hex').slice(0, 16);
      writeFileSync(
        join(dir, 'sw.js'),
        `const CACHE_NAME = ${JSON.stringify(cacheName)};\n` +
          `const PATHS = ${JSON.stringify(paths)};\n` +
          worker.code,
      );
    },
  };
}
