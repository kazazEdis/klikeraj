import {beforeEach, expect, test, vi} from 'vitest';
import {conflicts, decide, fresh} from '../equipment/branches';
import {project} from '../equipment/history';
import {
  handoff,
  type Inspection,
  type State,
  type Tool,
} from '../equipment/register';
import {openState, readPhoto, save, snapshots} from '../equipment/storage';
import {readState, syncLedgers} from './ledgers';
import {clearInventories, syncInventories} from './inventories';
import {SimulatedDrive} from './simulated';

const store = vi.hoisted(() => ({db: new Map<string, any>()}));
vi.mock('idb-keyval', () => {
  const at = (s: any, k: string) => (s?.label ?? '') + '|' + k;
  return {
    createStore: (label: string) =>
      Object.assign(
        async (_: string, work: (db: unknown) => unknown) =>
          work({
            get: (k: string) => structuredClone(store.db.get(at({label}, k))),
            put: (v: unknown, k: string) =>
              void store.db.set(at({label}, k), structuredClone(v)),
            delete: (k: string) => void store.db.delete(at({label}, k)),
          }),
        {label},
      ),
    promisifyRequest: async (x: unknown) => x,
    get: async (k: string, s?: unknown) =>
      structuredClone(store.db.get(at(s, k))),
    set: async (k: string, v: unknown) =>
      void store.db.set(at(undefined, k), structuredClone(v)),
    del: async (k: string) => void store.db.delete(at(undefined, k)),
    clear: async (s: any) => {
      for (const k of [...store.db.keys()])
        if (k.startsWith(s.label + '|')) store.db.delete(k);
    },
    update: async (k: string, fn: (v: unknown) => unknown) =>
      void store.db.set(at(undefined, k), fn(store.db.get(at(undefined, k)))),
  };
});
let drive: SimulatedDrive;
let phone: Map<string, any>;
let laptop: Map<string, any>;
const on = (device: Map<string, any>) => void (store.db = device);
async function sync(device: Map<string, any>) {
  on(device);
  await syncLedgers(drive.connect(), 'ana@example.com');
  return syncInventories(drive.connect());
}
beforeEach(() => {
  vi.useFakeTimers({now: Date.parse('2026-05-01T08:00:00Z')});
  drive = new SimulatedDrive();
  phone = new Map();
  laptop = new Map();
  on(phone);
});
const jpeg = 'data:image/jpeg;base64,/9j/AAAA';
const tool = (tag: string): Tool => ({
  ...{tag, model: 'Drill ' + tag, serial: '', hold: false},
});
const check = (photo = ''): Inspection => ({
  time: new Date().toISOString(),
  condition: 'Good',
  note: '',
  photo,
});
async function edit(
  device: Map<string, any>,
  work: (now: State) => Partial<State>,
  photos = new Map<string, string>(),
) {
  vi.advanceTimersByTime(1000);
  on(device);
  const now = await openState('');
  return save(now, {...now, ...work(now), dirty: true}, photos);
}
const add = (device: Map<string, any>, tag: string) =>
  edit(device, (now) => ({tools: [...now.tools, tool(tag)]}));
const lend = (device: Map<string, any>, tag: string, who: string, photo = '') =>
  edit(
    device,
    (now) => handoff(now, tool(tag), who, check(photo), false),
    photo ? new Map([[photo, jpeg]]) : undefined,
  );
async function view(device: Map<string, any>) {
  on(device);
  const now = await openState('');
  return now.tools
    .map((x) => {
      const loan = now.loans.find((l) => l.tag === x.tag && !l.back);
      return x.tag + (loan ? ':' + loan.worker : '');
    })
    .sort()
    .join(' ');
}
const link = {
  ...{id: 'sheet-00000001', folder: 'folder-0000001', files: {}},
  ...{version: '1', synced: '2026-05-01T08:00:00.000Z'},
};

test('two devices combine different items, handoffs and photos', async () => {
  await add(phone, '1');
  await lend(phone, '1', 'Ana', 'photo1');
  await add(laptop, '2');
  await sync(phone);
  await sync(laptop);
  await sync(phone);
  expect(await view(phone)).toBe('1:Ana 2');
  expect(await view(laptop)).toBe('1:Ana 2');
  expect(await readPhoto('photo1')).toBe(jpeg);
  const {uploads} = drive;
  await sync(laptop);
  await sync(phone);
  expect(drive.uploads).toBe(uploads);
});

test('one item lent on two devices is kept twice until the user decides', async () => {
  await add(phone, '1');
  await sync(phone);
  await sync(laptop);
  await lend(phone, '1', 'Ana');
  await lend(laptop, '1', 'Ivo');
  await sync(phone);
  await sync(laptop);
  await sync(phone);
  expect(await view(phone)).toBe('1:Ivo');
  expect(await view(laptop)).toBe('1:Ivo');
  on(phone);
  const now = await openState('');
  const copy = {rows: now.rows!, shared: now.shared ?? fresh};
  const [question] = conflicts(copy);
  expect([question.current.person, question.other.person]).toEqual([
    'Ivo',
    'Ana',
  ]);
  const next = decide(copy, question.current.id);
  await save(
    now,
    {...now, ...project(next.rows), dirty: true},
    undefined,
    next.shared,
  );
  await sync(phone);
  await sync(laptop);
  expect(await view(laptop)).toBe('1:Ana');
  expect((await openState('')).shared?.aside).toEqual([]);
});

test('an upload that was overtaken is merged, not lost', async () => {
  await add(phone, '1');
  await sync(phone);
  await sync(laptop);
  await add(phone, '2');
  await add(laptop, '3');
  drive.before = async () => {
    await sync(laptop);
    on(phone);
  };
  await expect(sync(phone)).rejects.toThrow('Changed');
  await sync(phone);
  await sync(laptop);
  expect(await view(phone)).toBe('1 2 3');
  expect(await view(laptop)).toBe('1 2 3');
});

test('a handoff saved in the last moment before an upload is kept', async () => {
  await add(phone, '1');
  await sync(phone);
  await sync(laptop);
  await add(phone, '2');
  await lend(laptop, '1', 'Ana');
  drive.during = async () => {
    await sync(laptop);
    on(phone);
  };
  await expect(sync(phone)).rejects.toThrow('Changed');
  expect(drive.refused).toBe(1);
  await sync(phone);
  await sync(laptop);
  expect(await view(phone)).toBe('1:Ana 2');
  expect(await view(laptop)).toBe('1:Ana 2');
});

test('a restored backup is not undone, and the other device keeps a recovery point', async () => {
  const old = await add(phone, '1');
  await add(phone, '2');
  await sync(phone);
  await sync(laptop);
  await edit(phone, () => project(old.rows));
  await sync(phone);
  expect((await sync(laptop)).replaced).toBe(true);
  expect(await view(laptop)).toBe('1');
  expect((await snapshots(''))[0].rows).toHaveLength(2);
  await sync(phone);
  expect(await view(phone)).toBe('1');
});

test('a device that joins after a restore still adds its own items', async () => {
  const old = await add(phone, '1');
  await add(phone, '2');
  await sync(phone);
  await edit(phone, () => project(old.rows));
  await sync(phone);
  await add(laptop, '3');
  await sync(laptop);
  await sync(phone);
  expect(await view(phone)).toBe('1 3');
});

test('an inventory in a sheet stays there until it is moved', async () => {
  await add(phone, '1');
  await edit(phone, () => ({link}));
  await sync(phone);
  const file = [...drive.files.values()].find((x) => x.kind === 'inventory')!;
  expect(JSON.parse(await file.body.text())).toMatchObject({
    ...{sheet: link.id, rows: []},
  });
  await sync(laptop);
  expect((await readState())?.inventories?.['']).toMatchObject({
    ...{link: '', sheet: link.id},
  });
  await edit(phone, () => ({link: undefined}));
  await sync(phone);
  await sync(laptop);
  expect(await view(laptop)).toBe('1');
  expect((await readState())?.inventories?.['']).toMatchObject({
    ...{link: '', sheet: ''},
  });
});

test('another device learns where an inventory it already had is shared', async () => {
  await add(phone, '1');
  await sync(phone);
  await sync(laptop);
  for (const place of [undefined, 'file' as const]) {
    await edit(phone, () => ({link: {...link, place}}));
    await sync(phone);
    await sync(laptop);
    expect((await readState())?.inventories?.['']).toMatchObject({
      ...{link: '', sheet: (place ? 'file:' : '') + link.id},
    });
  }
});

test('a place that an older version did not record is added once', async () => {
  await add(phone, '1');
  await sync(phone);
  await edit(phone, () => ({link}));
  await sync(phone);
  // What an older version left behind, here and in Drive.
  const [main] = drive.live('inventory');
  const stored = drive.files.get(main.id)!;
  const body = JSON.parse(await stored.body.text());
  const old = JSON.stringify({...body, sheet: '', placed: 0});
  await drive.put(main.id, stored.name, new Blob([old]));
  const state = (await readState())!;
  Object.assign(state.inventories![''], {
    ...{sheet: '', placed: 0, sums: [drive.files.get(main.id)!.sum]},
  });
  store.db.set('|klikeraj-drive-sync-v1', state);
  await sync(phone);
  expect((await readState())?.inventories?.['']).toMatchObject({
    ...{link: link.id, sheet: link.id, placed: 1},
  });
  const {uploads} = drive;
  await sync(phone);
  expect(drive.uploads).toBe(uploads);
});

test('damaged files and missing photos never replace the local copy', async () => {
  await add(phone, '1');
  await lend(phone, '1', 'Ana', 'photo1');
  await sync(phone);
  const photo = [...drive.files.values()].find((x) => x.kind === 'photo')!;
  photo.trashed = true;
  await add(laptop, '2');
  expect((await sync(laptop)).unreadable).toHaveLength(1);
  expect(await view(laptop)).toBe('2');
  photo.trashed = false;
  const file = [...drive.files.values()].find((x) => x.kind === 'inventory')!;
  const good = file.body;
  await drive.put(file.id, file.name, new Blob(['{}']));
  expect((await sync(phone)).unreadable).toHaveLength(1);
  await drive.put(file.id, file.name, good);
  await sync(laptop);
  expect(await view(laptop)).toBe('1:Ana 2');
});

test('logging out can clear only what Drive already has', async () => {
  await add(phone, '1');
  await sync(phone);
  await clearInventories((await readState())!);
  expect(await view(phone)).toBe('');
  await sync(laptop);
  await add(laptop, '2');
  await clearInventories((await readState())!);
  expect(await view(laptop)).toBe('1 2');
});
