import {beforeEach, expect, test, vi} from 'vitest';
import {invite} from './access';
import type {Link} from './register';
import {SimulatedFile} from './simulatedFile';
import {tryAlone, tryAsGuest, tryTogether} from './trialSteps';

vi.mock('idb-keyval', () => ({
  createStore: () => async () => undefined,
  get: async () => undefined,
  set: async () => undefined,
}));
const jpeg = 'data:image/jpeg;base64,/9j/AAAA';
let drive: SimulatedFile;
let made: Link | undefined;
let results: {name: string; ok: boolean; note?: string}[];
const report = (name: string, ok: boolean, note?: string) =>
  void results.push({name, ok, note});
const alone = () => tryAlone('owner', jpeg, report, (link) => (made = link));
beforeEach(() => {
  drive = new SimulatedFile();
  results = [];
  made = undefined;
});

test('one account passes every check and leaves only the test inventory', async () => {
  const link = await alone();
  expect(results.filter((x) => !x.ok)).toEqual([]);
  expect(results).toHaveLength(6);
  expect(link?.id).toBe(made?.id);
  const kinds = [...drive.files.keys()].map((x) => x.replace(/\d+/, ''));
  expect(kinds.sort()).toEqual(['folder', 'photo', 'shared']);
}, 20000);
test('two accounts pass together', async () => {
  const link = (await alone())!;
  await invite('owner', link, 'guest@example.com');
  results = [];
  const [photo] = await Promise.all([
    tryAsGuest('guest@example.com', link, jpeg, report),
    tryTogether('owner', link, jpeg, report),
  ]);
  expect(results.filter((x) => !x.ok)).toEqual([]);
  expect(results).toHaveLength(6);
  expect(photo).toMatch(/^photo/);
}, 40000);
test('an unsafe Drive fails the first check and stops there', async () => {
  drive.careless = true;
  expect(await alone()).toBeUndefined();
  expect(results).toEqual([
    {name: 'Google refuses an outdated save', ok: false, note: ''},
  ]);
  expect(drive.files.size).toBe(0);
});
test('an account that was not invited sees nothing', async () => {
  const link = (await alone())!;
  await expect(
    tryAsGuest('stranger@example.com', link, jpeg, report),
  ).rejects.toThrow('404');
}, 20000);
