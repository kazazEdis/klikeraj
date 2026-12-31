import {request} from '../google';
import {createFile} from './google';
import {packed, type Resources} from './access';
import {erase, head, pause, replace, savesAreSafe, wait} from './file';
import {project, upgrade} from './history';
import {empty, handoff, openLoans, type Link, type State} from './register';
import {send, storeOf} from './shared';

// Tries a shared inventory file on real Google Drive, with made-up items.
// Only the hidden test page uses it.
export type Report = (name: string, ok: boolean, note?: string) => void;
const place = 'file';
const store = storeOf({place});
const tags = Array.from({length: 12}, (_, i) => String(i + 1));
const guest = 'Test guest';
const [contested, greeting] = ['11', '12'];
type Shared = State & {link: Link};

async function step(
  report: Report,
  name: string,
  action: () => Promise<boolean | string>,
) {
  try {
    const result = await action();
    report(name, result !== false, result === false ? '' : noteOf(result));
    return result !== false;
  } catch (e) {
    report(name, false, e instanceof Error ? e.message : '');
    return false;
  }
}
const noteOf = (result: boolean | string) =>
  typeof result === 'string' ? result : '';
const seconds = (since: number) =>
  ((performance.now() - since) / 1000).toFixed(1) + ' s';

async function open(token: string, link: Resources): Promise<Shared> {
  const found = await store.pull(token, link.id, undefined, link.folder);
  return {...found.data, link: found.link, dirty: false, revision: ''};
}
// Checks an item out, or returns it when it is out already.
async function pass(
  token: string,
  from: Shared,
  tag: string,
  person: string,
  photo = '',
) {
  const tool = from.tools.find((x) => x.tag === tag)!;
  const check = {
    ...{time: new Date().toISOString(), condition: 'Good' as const},
    ...{note: '', photo: photo && 'trial-photo'},
  };
  const back = openLoans(from).has(tag);
  const next = {...from, ...handoff(from, tool, person, check, back)};
  const result = await send(
    ...([token, from, next] as const),
    new Map(photo ? [['trial-photo', photo]] : []),
    async () => {},
    () => true,
  );
  return !!result && 'saved' in result;
}
async function sees(token: string, photo: string, jpeg: string) {
  const response = await request(
    token,
    'https://www.googleapis.com/drive/v3/files/' + photo + '?alt=media',
  );
  const bytes = new Uint8Array(await response.arrayBuffer());
  return btoa(String.fromCharCode(...bytes)) === jpeg.split(',')[1];
}
const lastOf = (state: State, tag: string) =>
  state.rows!.filter((x) => x.tag === tag).at(-1)!;

// Everything that one account can check. `made` gets the files to delete.
export async function tryAlone(
  token: string,
  jpeg: string,
  report: Report,
  made: (link: Link) => void,
): Promise<Link | undefined> {
  if (
    !(await step(report, 'Google refuses an outdated save', () =>
      savesAreSafe(token),
    ))
  )
    return;
  await step(report, 'Ten saves at once, and only one wins', async () => {
    const id = await createFile(
      token,
      {name: 'Klikeraj – save check', mimeType: packed},
      'first',
      packed,
    );
    try {
      const {etag} = await head(token, id);
      const saved = await Promise.all(
        tags.slice(0, 10).map((tag) => replace(token, id, etag, tag)),
      );
      return saved.filter(Boolean).length === 1;
    } finally {
      await erase(token, id).catch(() => {});
    }
  });
  let link: Link | undefined;
  await step(report, 'The shared file opens with the same items', async () => {
    const tools = tags.map((tag) => ({
      ...{tag, model: 'Test item ' + tag, serial: '', hold: false},
    }));
    const first = {...empty, tools};
    link = await store.publish(
      token,
      {...first, ...project(upgrade(first))},
      new Map(),
    );
    made(link);
    const found = await open(token, link);
    return found.tools.length === tags.length;
  });
  if (!link) return;
  const file = link;
  await step(report, 'Five phones at once, and nothing gets lost', async () => {
    const since = performance.now();
    const saved = await Promise.all(
      tags.slice(0, 5).map(async (tag) => {
        const person = 'Test phone ' + tag;
        const out = await pass(token, await open(token, file), tag, person);
        return out && pass(token, await open(token, file), tag, person);
      }),
    );
    const now = await open(token, file);
    return (
      saved.every(Boolean) &&
      now.rows!.length === tags.length + 10 &&
      !openLoans(now).size &&
      seconds(since)
    );
  });
  await step(report, 'A photo is saved and opens again', async () => {
    const saved = await pass(
      ...([token, await open(token, file), '1', 'Test owner', jpeg] as const),
    );
    const {photo} = lastOf(await open(token, file), '1');
    return saved && sees(token, photo, jpeg);
  });
  await step(report, 'A pause stops saving, and it can resume', async () => {
    const from = await open(token, file);
    await pause(token, file.id, true);
    const stopped = await pass(token, from, '2', 'Test owner').then(
      () => false,
      (e) => e.message === 'Paused',
    );
    await pause(token, file.id, false);
    return stopped && pass(token, from, '2', 'Test owner');
  });
  return file;
}

async function until(
  token: string,
  link: Resources,
  ready: (state: State) => boolean,
  limit: number,
) {
  const end = Date.now() + limit;
  let version = '';
  while (Date.now() < end) {
    const latest = await store.version(token, link.id);
    if (latest !== version) {
      const state = await open(token, link);
      if (ready(state)) return state;
      version = latest;
    }
    await wait(2000);
  }
  throw Error('Timeout');
}
const issues = (state: State, tag: string, person?: string) =>
  state.rows!.filter(
    (x) =>
      x.tag === tag && x.event === 'Issue' && (!person || x.person === person),
  ).length;

// Both accounts change four own items and fight over one more.
async function race(
  token: string,
  from: Shared,
  own: string[],
  person: string,
) {
  const fight = pass(token, from, contested, person);
  let saved = true;
  for (const tag of own)
    saved = (await pass(token, from, tag, person)) && saved;
  await fight;
  return saved;
}
const [mine, theirs] = [tags.slice(2, 6), tags.slice(6, 10)];
const settled = (state: State) =>
  mine.every((tag) => issues(state, tag, 'Test owner') === 1) &&
  theirs.every((tag) => issues(state, tag, guest) === 1) &&
  issues(state, contested) > 0;

// Runs in the owner's browser while the second account runs `tryAsGuest`.
export async function tryTogether(
  token: string,
  link: Link,
  jpeg: string,
  report: Report,
  patience = 15 * 60000,
) {
  let from: Shared | undefined;
  await step(report, 'The second account saved a handoff', async () => {
    await until(token, link, (x) => issues(x, greeting) > 0, patience);
    from = await open(token, link);
    return true;
  });
  if (!from) return;
  const start = from;
  await step(report, 'The owner can open the coworker’s photo', () =>
    sees(token, lastOf(start, greeting).photo, jpeg),
  );
  await finish(token, link, report, () =>
    race(token, start, mine, 'Test owner'),
  );
}
export async function tryAsGuest(
  token: string,
  link: Resources,
  jpeg: string,
  report: Report,
) {
  const from = await open(token, link);
  await step(report, 'The coworker can open the owner’s photo', () =>
    sees(token, lastOf(from, '1').photo, jpeg),
  );
  if (
    !(await step(report, 'The coworker can save a handoff with a photo', () =>
      pass(token, from, greeting, guest, jpeg),
    ))
  )
    return;
  const start = await open(token, link);
  await finish(token, link, report, () => race(token, start, theirs, guest));
  return lastOf(await open(token, link), greeting).photo;
}
function finish(
  token: string,
  link: Resources,
  report: Report,
  run: () => Promise<boolean>,
) {
  return step(
    report,
    'Two accounts at once: nothing gets lost, and one item has one holder',
    async () => {
      const since = performance.now();
      if (!(await run())) return false;
      const state = await until(token, link, settled, 2 * 60000);
      return issues(state, contested) === 1 && seconds(since);
    },
  );
}
