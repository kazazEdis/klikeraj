import {beforeEach, expect, test, vi} from 'vitest';
import {key} from './model';
import {
  change,
  onSave,
  read,
  readCounters,
  remove,
  write,
  writeCounters,
} from './records';

const db = vi.hoisted(() => new Map<string, unknown>());
vi.mock('idb-keyval', () => ({
  get: async (k: string) => db.get(k),
  set: async (k: string, v: unknown) => void db.set(k, v),
  del: async (k: string) => void db.delete(k),
  update: async (k: string, fn: (v: unknown) => unknown) =>
    void db.set(k, fn(db.get(k))),
}));
beforeEach(() => {
  db.clear();
  localStorage.clear();
});

test('records keep the storage keys and shapes of earlier versions', async () => {
  db.set('custom-ledger-old', {revision: 3});
  expect(await read('custom-ledger-old')).toEqual({revision: 3});
  localStorage.setItem(key, 'saved before');
  expect(readCounters()).toBe('saved before');
  writeCounters('saved before', 'after');
  expect(localStorage.getItem('klikeraj-v1')).toBe('after');
});
test('every save is reported once, after it is stored', async () => {
  const seen: [string, unknown][] = [];
  const stop = onSave((k) => seen.push([k, db.get(k) ?? readCounters()]));
  await write('a', 1);
  await change<number>('a', (old = 0) => old + 1);
  await remove('a');
  writeCounters(null, 'counters');
  stop();
  await write('a', 3);
  expect(seen).toEqual([
    ['a', 1],
    ['a', 2],
    ['a', null],
    [key, 'counters'],
  ]);
});
test('a rejected change keeps the old value and is not reported', async () => {
  await write('a', 1);
  const listener = vi.fn();
  const stop = onSave(listener);
  await expect(
    change('a', () => {
      throw Error('Stale');
    }),
  ).rejects.toThrow('Stale');
  localStorage.setItem(key, 'other tab');
  expect(writeCounters('mine', 'next')).toBe(false);
  stop();
  expect(db.get('a')).toBe(1);
  expect(readCounters()).toBe('other tab');
  expect(listener).not.toHaveBeenCalled();
});
test('a failing listener does not turn a stored record into an error', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const stop = onSave(() => {
    throw Error();
  });
  await write('a', 1);
  expect(writeCounters(null, 'counters')).toBe(true);
  stop();
  expect(log).toHaveBeenCalledTimes(2);
  log.mockRestore();
});
