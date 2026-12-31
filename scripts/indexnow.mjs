import {readFileSync, readdirSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';

const host = 'klikeraj.com';
const site = 'https://' + host;
const keyFile = readdirSync('public').find((name) =>
  /^[a-f0-9]{32}\.txt$/.test(name),
);
const key = keyFile.slice(0, -4);
const keyLocation = site + '/' + keyFile;
const sitemap = readFileSync('public/sitemap.xml', 'utf8');
const changed = new Set(process.argv.slice(2));
const urlList = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)]
  .map((match) => match[1])
  .filter((url) => {
    const {origin, pathname} = new URL(url);
    if (origin !== site) throw Error('Unexpected sitemap origin');
    const file =
      pathname === '/hr/' ? 'index.html' : pathname.slice(1) + 'index.html';
    return changed.has('site/' + file);
  });
console.log(urlList);
if (urlList.length && process.env.SUBMIT_INDEXNOW === 'true') {
  // Wait for Pages to publish this revision before notifying search engines.
  async function read(url) {
    const result = await fetch(url, {signal: AbortSignal.timeout(10000)});
    return result.ok ? (await result.text()).trim() : '';
  }
  for (let attempt = 0; ; attempt++) {
    try {
      if (
        (await read(site + '/search-revision.txt')) ===
          process.env.GITHUB_SHA &&
        (await read(keyLocation)) === key
      )
        break;
    } catch (error) {
      console.warn(error.message);
    }
    if (attempt === 19) throw Error('Could not confirm production deployment');
    await delay(15000);
  }
  const response = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({host, key, keyLocation, urlList}),
  });
  console.log('IndexNow', response.status);
  if (!response.ok) throw Error(await response.text());
}
