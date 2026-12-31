import {beforeEach, expect, test, vi} from 'vitest';
import {project, upgrade} from './history';
import {
  empty,
  handoff,
  openLoans,
  parseTools,
  type Link,
  type State,
} from './register';
import {send, storeOf} from './shared';
import {SimulatedSheet} from './simulated';

vi.mock('idb-keyval', () => ({
  createStore: () => async () => undefined,
  promisifyRequest: async () => undefined,
  get: async () => undefined,
  set: async () => undefined,
  del: async () => undefined,
  update: async () => undefined,
  clear: async () => undefined,
}));
type Shared = State & {link: Link};
const jpeg = 'data:image/jpeg;base64,/9j/AAAA';
let google: SimulatedSheet;
let link: Link;
// What each place that keeps a shared inventory has to do. Rows and their
// order are the same for the owner and for every coworker.
beforeEach(async () => {
  google = new SimulatedSheet();
  const tools = parseTools('Tag,Model,Serial\n1,Drill,a\n2,Saw,b\n3,Ladder,c');
  const first = {...empty, tools};
  link = await storeOf({}).publish('owner', {
    ...first,
    ...project(upgrade(first)),
  });
});
async function open(): Promise<Shared> {
  const {data, link: found} = await storeOf(link).pull(
    ...(['token', link.id, undefined, link.folder] as const),
  );
  return {...data, link: found, dirty: false, revision: ''};
}
let clock = Date.parse('2027-01-02T08:00:00Z');
const inspect = (photo = '') => ({
  time: new Date((clock += 1000)).toISOString(),
  ...{condition: 'Good' as const, note: '', photo},
});
function take(from: Shared, tag: string, person: string, photo = '') {
  const tool = from.tools.find((x) => x.tag === tag)!;
  const back = openLoans(from).has(tag);
  const next = {...from, ...handoff(from, tool, person, inspect(photo), back)};
  return send(
    ...(['token', from, next] as const),
    new Map(photo ? [[photo, jpeg]] : []),
    async () => {},
    () => true,
  );
}
async function holders() {
  const now = openLoans(await open());
  return [...now].map(([tag, loan]) => tag + ':' + loan.worker).sort();
}

test('a handoff with a photo is saved for everyone', async () => {
  const result = await take(await open(), '1', 'Ana', 'photo-local');
  expect(result).toHaveProperty('saved');
  const now = await open();
  expect(await holders()).toEqual(['1:Ana']);
  expect(now.loans[0].out.photo).toMatch(/^photo\d+$/);
});
test('an outdated save is refused and writes nothing', async () => {
  const old = await open();
  await take(old, '1', 'Ana');
  const {writes} = google;
  const next = {...old, ...handoff(old, old.tools[1], 'Ivo', inspect(), false)};
  await expect(
    storeOf(old.link).publish('token', next, new Map()),
  ).rejects.toThrow('Conflict');
  expect(google.writes).toBe(writes);
  expect(await holders()).toEqual(['1:Ana']);
});
test('changes to different items both count', async () => {
  const [ana, ivo] = [await open(), await open()];
  await take(ana, '1', 'Ana');
  expect(await take(ivo, '2', 'Ivo')).toHaveProperty('saved');
  expect(await holders()).toEqual(['1:Ana', '2:Ivo']);
});
test('only the first person gets an item, and the other sees who has it', async () => {
  const [ana, ivo] = [await open(), await open()];
  await take(ana, '1', 'Ana');
  const result = await take(ivo, '1', 'Ivo');
  expect(result && 'newer' in result && result.newer.loans[0].worker).toBe(
    'Ana',
  );
  expect(await holders()).toEqual(['1:Ana']);
});
test('a save in the last moment before another one is kept', async () => {
  const [ana, ivo] = [await open(), await open()];
  google.before = () => take(ana, '1', 'Ana');
  expect(await take(ivo, '2', 'Ivo')).toHaveProperty('saved');
  expect(await holders()).toEqual(['1:Ana', '2:Ivo']);
});
test('three people saving at the same moment lose nothing', async () => {
  const people = [await open(), await open(), await open()];
  const results = await Promise.all(
    people.map((from, n) => take(from, String(n + 1), 'Person ' + n)),
  );
  expect(results.every((x) => x && 'saved' in x)).toBe(true);
  expect(await holders()).toEqual(['1:Person 0', '2:Person 1', '3:Person 2']);
});
test('a save whose answer got lost is in the register once', async () => {
  const from = await open();
  google.lost = true;
  await expect(take(from, '1', 'Ana')).rejects.toThrow('Failed to fetch');
  expect(await holders()).toEqual(['1:Ana']);
  expect((await open()).rows).toHaveLength(4);
});
test('a save that arrived counts once when someone follows right after it', async () => {
  const [ana, ivo] = [await open(), await open()];
  google.after = () => take(ivo, '2', 'Ivo');
  expect(await take(ana, '1', 'Ana')).toHaveProperty('saved');
  expect(await holders()).toEqual(['1:Ana', '2:Ivo']);
  expect((await open()).rows).toHaveLength(5);
});
test('nothing is saved after access ends', async () => {
  const from = await open();
  google.revoked = true;
  await expect(take(from, '1', 'Ana')).rejects.toThrow('403');
  google.revoked = false;
  expect(await holders()).toEqual([]);
});
test('nothing is sent once the session has ended', async () => {
  const from = await open();
  const {writes} = google;
  const next = {
    ...from,
    ...handoff(from, from.tools[0], 'Ana', inspect(), false),
  };
  const args = ['token', from, next, new Map()] as const;
  expect(
    await send(
      ...args,
      async () => {},
      () => false,
    ),
  ).toBeUndefined();
  expect(google.writes).toBe(writes);
});
test('a place from a newer Klikeraj is not treated as a sheet', () => {
  expect(() => storeOf({place: 'file'})).toThrow('Layout');
});
