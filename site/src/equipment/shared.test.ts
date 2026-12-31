import {beforeEach, describe, expect, test, vi} from 'vitest';
import {inspectResource, invite, inviteUrl, revoke, teamLink} from './access';
import {project, upgrade} from './history';
import {
  empty,
  handoff,
  openLoans,
  parseTools,
  type Link,
  type State,
} from './register';
import {head, pause} from './file';
import {send, storeOf} from './shared';
import {SimulatedSheet} from './simulated';
import {SimulatedFile} from './simulatedFile';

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
let google: SimulatedSheet | SimulatedFile;
let link: Link;
async function start(place?: 'file') {
  google = place ? new SimulatedFile() : new SimulatedSheet();
  const tools = parseTools('Tag,Model,Serial\n1,Drill,a\n2,Saw,b\n3,Ladder,c');
  const first = {...empty, tools};
  link = await storeOf({place}).publish(
    'token',
    {...first, ...project(upgrade(first))},
    new Map(),
  );
}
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

// What each place that keeps a shared inventory has to do.
describe.each([
  ['sheet', undefined],
  ['file', 'file' as const],
])('in a %s', (_name, place) => {
  beforeEach(() => start(place));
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
    const next = {
      ...old,
      ...handoff(old, old.tools[1], 'Ivo', inspect(), false),
    };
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
});
test('a save whose answer got lost is in the register once', async () => {
  await start();
  const from = await open();
  google.lost = true;
  await expect(take(from, '1', 'Ana')).rejects.toThrow('Failed to fetch');
  expect(await holders()).toEqual(['1:Ana']);
  expect((await open()).rows).toHaveLength(4);
});
test('a place from a newer Klikeraj is not treated as a sheet', () => {
  expect(() => storeOf({place: 'elsewhere'})).toThrow('Layout');
});
describe('only in a file', () => {
  let drive: SimulatedFile;
  beforeEach(async () => {
    localStorage.clear();
    await start('file');
    drive = google as SimulatedFile;
  });
  test('a save whose answer got lost is confirmed and counts once', async () => {
    drive.lost = true;
    expect(await take(await open(), '1', 'Ana')).toHaveProperty('saved');
    expect(await holders()).toEqual(['1:Ana']);
    expect((await open()).rows).toHaveLength(4);
  });
  test('a lost answer followed by someone else counts once', async () => {
    const [ana, ivo] = [await open(), await open()];
    drive.after = async () => {
      await take(ivo, '2', 'Ivo');
      drive.lost = true;
    };
    expect(await take(ana, '1', 'Ana')).toHaveProperty('saved');
    expect(await holders()).toEqual(['1:Ana', '2:Ivo']);
    expect((await open()).rows).toHaveLength(5);
  });
  test('a save that never arrived is repeated after someone else saved', async () => {
    const [ana, ivo] = [await open(), await open()];
    drive.before = async () => {
      await take(ivo, '2', 'Ivo');
      drive.dropped = true;
    };
    expect(await take(ana, '1', 'Ana')).toHaveProperty('saved');
    expect(await holders()).toEqual(['1:Ana', '2:Ivo']);
    expect((await open()).rows).toHaveLength(5);
  });
  test('a save that never arrived is reported', async () => {
    const from = await open();
    drive.dropped = true;
    await expect(take(from, '1', 'Ana')).rejects.toThrow('Failed to fetch');
    expect(await holders()).toEqual([]);
  });
  test('an old copy from Drive never replaces a newer handoff', async () => {
    const [ana, ivo] = [await open(), await open()];
    await take(ana, '1', 'Ana');
    drive.behind = 2;
    expect(await take(ivo, '2', 'Ivo')).toHaveProperty('saved');
    expect(drive.behind).toBe(0);
    expect(await holders()).toEqual(['1:Ana', '2:Ivo']);
  });
  test('more tries than a sheet, for phones that are often refused', async () => {
    const [ivo, ...others] = await Promise.all([1, 2, 3, 4, 5].map(open));
    const tags = ['1', '3', '1', '3'];
    async function busy() {
      const tag = tags.shift();
      if (!tag) return;
      others.pop();
      await take(await open(), tag, 'Ana');
      drive.before = busy;
    }
    drive.before = busy;
    expect(await take(ivo, '2', 'Ivo')).toHaveProperty('saved');
    expect(tags).toEqual([]);
    expect((await holders()).includes('2:Ivo')).toBe(true);
  });
  test('the check passes once a day and leaves no file behind', async () => {
    const before = [...drive.files.keys()];
    const store = storeOf(link);
    await store.check!('token', link);
    expect(drive.refused).toBe(2);
    await store.check!('token', link);
    expect(drive.refused).toBe(2);
    expect([...drive.files.keys()]).toEqual(before);
  });
  test('saving stops for everyone when outdated saves get through', async () => {
    const from = await open();
    const store = storeOf(link);
    drive.careless = true;
    await expect(store.check!('token', link)).rejects.toThrow('Paused');
    await expect(take(from, '1', 'Ana')).rejects.toThrow('Paused');
    expect((await open()).tools).toHaveLength(3);
    drive.careless = false;
    await store.check!('token', link);
    expect(await take(from, '1', 'Ana')).toHaveProperty('saved');
  });
  test('a refused first save in the check does not stop saving', async () => {
    drive.before = async () => {
      for (const file of drive.files.values()) file.etag += '-new';
    };
    await expect(storeOf(link).check!('token', link)).rejects.toThrow(
      'Changed',
    );
    expect(await take(await open(), '1', 'Ana')).toHaveProperty('saved');
  });
  test('each inventory resumes by its own check', async () => {
    const store = storeOf(link);
    await store.check!('token', link);
    const other = await store.publish('token', empty, new Map());
    await pause('token', other.id, true);
    await store.check!('token', other);
    expect((await head('token', other.id)).paused).toBe(false);
  });
  test('a failed creation leaves no folder behind', async () => {
    const before = drive.files.size;
    const tools = parseTools('Tag,Model,Serial\n1,Drill,a');
    const cover = {...tools[0], cover: 'absent'};
    const data = {...empty, tools: [cover]};
    await expect(
      storeOf(link).publish(
        ...([
          'token',
          {...data, ...project(upgrade(data))},
          new Map(),
        ] as const),
      ),
    ).rejects.toThrow();
    expect(drive.files.size).toBe(before);
  });
  test('only the owner uses it as a personal copy', async () => {
    const guest = 'ana@example.com';
    await invite('token', link, guest);
    const store = storeOf(link);
    await expect(store.pull(guest, link.id)).rejects.toThrow('Owner only');
    await expect(store.publish(guest, await open())).rejects.toThrow(
      'Owner only',
    );
  });
  test('changed history is not taken over silently', async () => {
    const before = await open();
    const rows = before.rows!.map((x) => ({...x, model: 'Other'}));
    await expect(
      storeOf(link).pull('token', link.id, {...before, rows}, link.folder),
    ).rejects.toThrow('Conflict');
  });
  test('a lost connection during the check does not stop saving', async () => {
    drive.dropped = true;
    await expect(storeOf(link).check!('token', link)).rejects.toThrow(
      'Failed to fetch',
    );
    expect(await take(await open(), '1', 'Ana')).toHaveProperty('saved');
  });
  test('a damaged file is reported and left alone', async () => {
    const {writes} = drive;
    drive.files.get(link.id)!.body = new Uint8Array([1, 2, 3]);
    await expect(open()).rejects.toThrow('Layout');
    expect(drive.writes).toBe(writes);
  });
  test('the file reaches invited people and the photo folder only', async () => {
    const guest = 'ana@example.com';
    await expect(
      inspectResource(guest, link.id, 'id', link.place),
    ).rejects.toThrow('404');
    await invite('token', link, guest);
    expect(await inspectResource(guest, link.id, 'id', link.place)).toBe(false);
    const found = teamLink(new URL(inviteUrl(link, 'en')).hash);
    expect(found).toEqual({id: link.id, folder: link.folder, place: 'file'});
    await revoke('token', link, guest);
    await expect(
      inspectResource(guest, link.id, 'id', link.place),
    ).rejects.toThrow('404');
  });
});
