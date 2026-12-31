import {beforeEach, expect, test, vi} from 'vitest';
import {
  addLedger,
  createLedger,
  deleteLedger,
  listLedgers,
  renameLedger,
} from '../loans/ledger';
import {bookKey} from '../loans/backup';
import {preset, revise, validStages, type Book} from '../loans/workflow';
import type {Drive, File} from './drive';
import {forget, readState, settle, syncLedgers} from './ledgers';
import {choose, merge, same, withdraw} from './merge';

const store = vi.hoisted(() => ({db: new Map<string, any>()}));
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(store.db.get(k)),
  set: async (k: string, v: unknown) =>
    void store.db.set(k, structuredClone(v)),
  del: async (k: string) => void store.db.delete(k),
  update: async (k: string, fn: (v: unknown) => unknown) =>
    void store.db.set(k, structuredClone(fn(structuredClone(store.db.get(k))))),
}));
// One Drive and several browsers, each with its own database.
class FakeDrive implements Drive {
  files = new Map<string, File & {body: Blob; name: string}>();
  count = 0;
  uploads = 0;
  before?: () => Promise<void> | void;
  async list() {
    return [...this.files.values()].map(({body: _, ...x}) => ({...x}));
  }
  async folder() {
    return this.add('folder', '', 'Klikeraj', new Blob(), '');
  }
  async download(id: string) {
    return this.files.get(id)!.body;
  }
  async sum(id: string) {
    const hook = this.before;
    this.before = undefined;
    await hook?.();
    return this.files.get(id)!.sum;
  }
  add(
    kind: File['kind'],
    ledger: string,
    name: string,
    body: Blob,
    hash: string,
  ) {
    const id = 'file' + String(++this.count).padStart(4, '0');
    const sum = 's' + this.count;
    this.files.set(id, {
      ...{id, sum, kind, ledger, name, body, hash},
      trashed: false,
      deleted: false,
    });
    return id;
  }
  async upload(file: Parameters<Drive['upload']>[0]) {
    this.uploads++;
    if (file.id) {
      const old = this.files.get(file.id)!;
      Object.assign(old, {body: file.body, sum: 's' + ++this.count});
      return {id: file.id, sum: old.sum};
    }
    const id = this.add(
      file.kind,
      file.ledger,
      file.name,
      file.body,
      file.hash ?? '',
    );
    return {id, sum: this.files.get(id)!.sum};
  }
  async trash(id: string, deleted: boolean) {
    Object.assign(this.files.get(id)!, {
      trashed: true,
      ...(deleted && {deleted}),
    });
  }
  live(kind: File['kind']) {
    return [...this.files.values()].filter(
      (x) => x.kind === kind && !x.trashed,
    );
  }
}
let drive: FakeDrive;
let phone: Map<string, any>;
let laptop: Map<string, any>;
const on = (device: Map<string, any>) => void (store.db = device);
const sync = (device: Map<string, any>) => {
  on(device);
  return syncLedgers(drive, 'ana@example.com');
};
beforeEach(() => {
  drive = new FakeDrive();
  phone = new Map();
  laptop = new Map();
  on(phone);
});
const jpeg = 'data:image/jpeg;base64,/9j/AAAA';
let clock = 1000;
async function trip() {
  const ledger = await createLedger({
    name: 'Trip',
    template: 'Shared expenses',
    book: {revision: 1, entries: [], ...preset('Shared expenses', (x) => x)},
  });
  return ledger.id;
}
const bookOf = (id: string): Book => store.db.get(bookKey(id));
function put(id: string, entry: string, text: string, photo = '') {
  const book = bookOf(id);
  const [, description, , , , receipt] = book.fields;
  const next = revise(
    book,
    {
      id: entry,
      stage: book.stages![0].id,
      values: {[description.id]: text, [receipt.id]: photo},
    },
    false,
    (clock += 1000),
  );
  store.db.set(bookKey(id), {...next, revision: book.revision + 1});
}
const texts = (id: string) => {
  const book = bookOf(id);
  return book.entries.map((x) => x.values[book.fields[1].id]).sort();
};
async function settled() {
  for (const device of [phone, laptop, phone, laptop]) await sync(device);
  const uploads = drive.uploads;
  await sync(phone);
  await sync(laptop);
  // Devices that agree must stop sending.
  expect(drive.uploads).toBe(uploads);
}

test('a second device receives ledgers with history and photos', async () => {
  const id = await trip();
  put(id, 'a', 'Dinner', jpeg);
  put(id, 'a', 'Late dinner', jpeg);
  await sync(phone);
  // The photo is stored once, although two versions use it.
  expect(drive.live('photo')).toHaveLength(1);
  expect(await drive.live('ledger')[0].body.text()).not.toContain('base64');
  await sync(laptop);
  expect((await listLedgers())[0]).toMatchObject({
    id,
    name: 'Trip',
    custom: true,
  });
  expect(texts(id)).toEqual(['Late dinner']);
  expect(bookOf(id).history).toHaveLength(1);
  expect(Object.values(bookOf(id).entries[0].values)).toContain(jpeg);
  await settled();
  for (const part of ['fields', 'stages', 'entries', 'history'] as const)
    expect(laptop.get(bookKey(id))[part]).toEqual(phone.get(bookKey(id))[part]);
});
test('changes to different entries combine without questions', async () => {
  const id = await trip();
  put(id, 'a', 'Dinner');
  await settled();
  on(phone);
  put(id, 'b', 'Fuel');
  on(laptop);
  put(id, 'c', 'Tolls');
  await settled();
  for (const device of [phone, laptop]) {
    on(device);
    expect(texts(id)).toEqual(['Dinner', 'Fuel', 'Tolls']);
    expect((await readState())?.clashes[id] ?? []).toEqual([]);
  }
});
test('an entry changed on both devices keeps both versions and asks once', async () => {
  const id = await trip();
  put(id, 'a', 'Dinner');
  await settled();
  on(phone);
  put(id, 'a', 'Phone');
  on(laptop);
  put(id, 'a', 'Laptop');
  await settled();
  const asked = [phone, laptop].filter((device) => {
    on(device);
    expect(texts(id)).toEqual(['Laptop']);
    expect(bookOf(id).history).toHaveLength(2);
    return device.get('klikeraj-drive-sync-v1').clashes[id]?.length;
  });
  expect(asked).toHaveLength(1);
  on(asked[0]);
  const [clash] = (await readState())!.clashes[id];
  const book = bookOf(id);
  store.db.set(bookKey(id), {
    ...choose(book, clash, (clock += 1000)),
    revision: book.revision + 1,
  });
  await settle(id, 'a');
  await settled();
  for (const device of [phone, laptop]) {
    on(device);
    expect(texts(id)).toEqual(['Phone']);
    expect(bookOf(id).history).toHaveLength(3);
    expect((await readState())?.clashes[id] ?? []).toEqual([]);
  }
});
test('an undone step stays undone and keeps what arrived meanwhile', async () => {
  const id = await trip();
  put(id, 'a', 'Dinner');
  put(id, 'a', 'Wrong');
  await settled();
  on(laptop);
  put(id, 'b', 'Fuel');
  await sync(laptop);
  await sync(phone);
  const book = bookOf(id);
  store.db.set(bookKey(id), {
    ...withdraw(book, 'a'),
    revision: book.revision + 1,
  });
  await settled();
  on(laptop);
  expect(texts(id)).toEqual(['Dinner', 'Fuel']);
  expect(bookOf(id).history).toEqual([]);
});
test('an upload by another device during a sync is merged, not replaced', async () => {
  const id = await trip();
  put(id, 'a', 'Dinner');
  await settled();
  on(laptop);
  put(id, 'c', 'Tolls');
  on(phone);
  put(id, 'b', 'Fuel');
  drive.before = async () => {
    await sync(laptop);
    on(phone);
  };
  await expect(sync(phone)).rejects.toThrow('Changed');
  await settled();
  on(phone);
  expect(texts(id)).toEqual(['Dinner', 'Fuel', 'Tolls']);
});
test('a save during a sync is sent by the next one', async () => {
  const id = await trip();
  put(id, 'a', 'Dinner');
  await settled();
  on(phone);
  put(id, 'b', 'Fuel');
  drive.before = () => put(id, 'c', 'Tolls');
  await sync(phone);
  await settled();
  on(laptop);
  expect(texts(id)).toEqual(['Dinner', 'Fuel', 'Tolls']);
});
test('deleting a ledger removes it everywhere, with its photos', async () => {
  const id = await trip();
  put(id, 'a', 'Dinner', jpeg);
  await settled();
  on(phone);
  await deleteLedger(id);
  await settled();
  expect(drive.live('ledger')).toEqual([]);
  expect(drive.live('photo')).toEqual([]);
  for (const device of [phone, laptop]) {
    on(device);
    expect(await listLedgers()).toEqual([]);
    expect(bookOf(id)).toBeUndefined();
  }
});
test('newer entries survive a deletion on the other device', async () => {
  const id = await trip();
  put(id, 'a', 'Dinner', jpeg);
  await settled();
  on(laptop);
  put(id, 'b', 'Fuel');
  on(phone);
  await deleteLedger(id);
  await settled();
  for (const device of [phone, laptop]) {
    on(device);
    expect(texts(id)).toEqual(['Dinner', 'Fuel']);
    expect(
      Object.values(bookOf(id).entries.find((x) => x.id === 'a')!.values),
    ).toContain(jpeg);
  }
});
test('files removed by hand in Drive never delete a local ledger', async () => {
  const id = await trip();
  put(id, 'a', 'Dinner');
  await settled();
  for (const file of drive.files.values()) file.trashed = true;
  await settled();
  expect(drive.live('ledger')).toHaveLength(1);
  on(phone);
  expect(texts(id)).toEqual(['Dinner']);
  drive.files.clear();
  await settled();
  on(laptop);
  expect(texts(id)).toEqual(['Dinner']);
});
test('a damaged file is reported and neither used nor overwritten', async () => {
  const id = await trip();
  put(id, 'a', 'Dinner');
  await settled();
  const [file] = drive.live('ledger');
  Object.assign(file, {body: new Blob(['{']), sum: 'edited'});
  on(phone);
  put(id, 'b', 'Fuel');
  expect((await sync(phone)).unreadable).toEqual(['Trip']);
  expect(await file.body.text()).toBe('{');
  expect(texts(id)).toEqual(['Dinner', 'Fuel']);
});
test('a failed photo download changes nothing and is tried again', async () => {
  const id = await trip();
  put(id, 'a', 'Dinner', jpeg);
  await sync(phone);
  const real = drive.download.bind(drive);
  drive.download = async (file) => {
    if (drive.files.get(file)!.kind === 'photo') throw Error('503');
    return real(file);
  };
  await expect(sync(laptop)).rejects.toThrow('503');
  expect(bookOf(id)).toBeUndefined();
  drive.download = real;
  await sync(laptop);
  expect(Object.values(bookOf(id).entries[0].values)).toContain(jpeg);
});
test('the newest name wins, and names may repeat', async () => {
  const id = await trip();
  await settled();
  on(laptop);
  await renameLedger(id, 'Summer');
  await settled();
  on(phone);
  expect((await listLedgers())[0].name).toBe('Summer');
});
test('signed loans, blank ledgers and other accounts are left alone', async () => {
  await addLedger('Friends', 'EUR');
  await addLedger('Blank', '', true);
  await sync(phone);
  expect(drive.files.size).toBe(0);
  await expect(syncLedgers(drive, 'other@example.com')).rejects.toThrow(
    'Account',
  );
});
test('a newer design keeps fields and steps that entries still use', () => {
  const base: Book = {
    revision: 1,
    entries: [],
    ...preset('Maintenance', (x) => x),
  };
  const extra = {
    ...base.fields[1],
    id: 'extra',
    name: 'Serial',
    required: true,
  };
  const step = {
    ...base.stages![0],
    id: 'parts',
    name: 'Waiting',
    next: ['gone'],
  };
  const mine: Book = {
    ...base,
    designed: 5,
    fields: [...base.fields, extra],
    stages: [...base.stages!, step],
    entries: [
      {
        id: 'a',
        values: {extra: '42'},
        stage: 'parts',
        from: '2026-01-01T00:00:00.000Z',
      },
    ],
  };
  const theirs: Book = {...base, designed: 9, fields: base.fields.slice(0, 3)};
  const one = merge(mine, theirs).book;
  const two = merge(theirs, mine).book;
  expect(same(one, two)).toBe(true);
  expect(one.fields.map((f) => f.name)).toEqual([
    ...base.fields.slice(0, 3).map((f) => f.name),
    'Serial',
  ]);
  expect(validStages(one.stages!, one.entries)).toBe(true);
  expect(same(merge(one, theirs).book, one)).toBe(true);
});
test('logging out of a shared computer removes only what Drive has', async () => {
  const id = await trip();
  put(id, 'a', 'Dinner');
  await settled();
  on(laptop);
  const other = await createLedger({
    name: 'Home',
    book: {revision: 1, entries: [], ...preset('Money', (x) => x)},
  });
  await forget(true);
  expect((await listLedgers()).map((x) => x.id)).toEqual([other.id]);
  expect(await readState()).toBeUndefined();
  // Drive and the phone keep the ledger.
  await sync(phone);
  expect(texts(id)).toEqual(['Dinner']);
  expect(drive.live('ledger')).toHaveLength(1);
});
