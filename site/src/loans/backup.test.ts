import {beforeEach, expect, test, vi} from 'vitest';
import {
  addLedger,
  createLedger,
  deleteLedger,
  listLedgers,
  renameLedger,
  type Ledger,
} from './ledger';
import {bookKey, pack, unpack} from './backup';
import {passcode, preset, revise, type Book} from './workflow';

const db = vi.hoisted(() => new Map<string, unknown>());
vi.mock('idb-keyval', () => ({
  get: async (k: string) => db.get(k),
  set: async (k: string, v: unknown) => void db.set(k, v),
  del: async (k: string) => void db.delete(k),
  update: async (k: string, fn: (v: unknown) => unknown) =>
    void db.set(k, fn(db.get(k))),
}));
beforeEach(() => db.clear());

const ledger: Ledger = {
  id: 'one',
  name: 'Tools',
  currency: '',
  custom: true,
  template: 'Inventory & logistics',
};
const jpeg = 'data:image/jpeg;base64,/9j/AAAA';
function sample(): Book {
  const book: Book = {
    revision: 7,
    entries: [],
    ...preset('Inventory & logistics', (x) => x),
  };
  const values = {[book.fields[1].id]: 'Box'};
  const first = {id: 'a', values, stage: book.stages![0].id, photo: jpeg};
  return revise(revise(book, first, false, 10), {
    ...first,
    stage: book.stages![1].id,
    note: 'Shelf 2',
  });
}
const altered = (change: (file: any) => void) => {
  const file = JSON.parse(pack(ledger, sample()));
  change(file);
  return () => unpack(JSON.stringify(file));
};

test('a backup restores fields, steps, history and photos', () => {
  const book = sample();
  const restored = unpack(pack(ledger, book));
  expect(restored.name).toBe('Tools');
  expect(restored.template).toBe('Inventory & logistics');
  for (const key of ['fields', 'stages', 'entries', 'history'] as const)
    expect(restored.book[key]).toEqual(book[key]);
});
test('ledgers saved before workflows existed can be backed up', () => {
  const field = {id: 'f', name: 'Note', kind: 'Text', required: false};
  const old = {
    revision: 1,
    fields: [{...field, options: ''}],
    entries: [{id: 'a', values: {f: 'Hello'}}],
  } as Book;
  const {book} = unpack(pack({...ledger, template: undefined}, old));
  expect(book.entries).toEqual(old.entries);
  expect(book.stages).toEqual([]);
});
test('restoring adds a separate ledger and keeps the original', async () => {
  const original = await addLedger('Tools', '', true);
  db.set(bookKey(original.id), 'untouched');
  const copy = await createLedger(unpack(pack(ledger, sample())), ['Tools (2)']);
  expect(copy.name).toBe('Tools (3)');
  expect((await listLedgers()).map((x) => x.name)).toEqual([
    'Tools',
    'Tools (3)',
  ]);
  expect(db.get(bookKey(original.id))).toBe('untouched');
  expect(db.get(bookKey(copy.id))).toMatchObject({revision: 1});
});
test('the manager password still works after restoring', async () => {
  const guard = await passcode('long password', bookKey(ledger.id));
  const {book} = unpack(pack(ledger, {...sample(), guard}));
  expect(await passcode('long password', book.salt!)).toBe(book.guard);
  // A second backup must keep the original salt, not the new ledger ID.
  const again = unpack(pack({...ledger, id: 'two'}, book));
  expect(again.book.salt).toBe(bookKey(ledger.id));
});
test('damaged and foreign files are rejected', () => {
  expect(altered(() => {})).not.toThrow();
  expect(altered((f) => (f.format = 'equipment-v2'))).toThrow();
  expect(altered((f) => (f.name = ' '))).toThrow();
  expect(altered((f) => (f.book.entries[0].photo = 'https://x.test/a'))).toThrow();
  expect(altered((f) => (f.book.entries[0].from = 'yesterday'))).toThrow();
  expect(altered((f) => (f.book.entries[0].values = {a: 1}))).toThrow();
  expect(altered((f) => (f.book.entries[0].stage = 'missing'))).toThrow();
  expect(altered((f) => (f.book.fields[1].id = f.book.fields[0].id))).toThrow();
  expect(altered((f) => (f.book.stages[0].next = []))).toThrow();
});
test('renaming keeps the ID and rejects names in use', async () => {
  const a = await addLedger('Tools', '', true);
  await addLedger('Van', '', true);
  await expect(renameLedger(a.id, 'van')).rejects.toThrow();
  await expect(renameLedger(a.id, 'Main', ['main'])).rejects.toThrow();
  await renameLedger(a.id, ' TOOLS ');
  expect((await listLedgers())[0]).toMatchObject({id: a.id, name: 'TOOLS'});
});
test('deleting removes only the chosen ledger and its records', async () => {
  const data = unpack(pack(ledger, sample()));
  const a = await createLedger(data);
  const b = await createLedger(data);
  await deleteLedger(a.id);
  expect(await listLedgers()).toEqual([b]);
  expect(db.has(bookKey(a.id))).toBe(false);
  expect(db.has(bookKey(b.id))).toBe(true);
});
