import {beforeEach, expect, test} from 'vitest';
import type {Drive, File} from './drive';
import {SimulatedDrive} from './simulated';

let google: SimulatedDrive;
let drive: Drive;
const body = (data: unknown) =>
  new Blob([JSON.stringify(data)], {type: 'application/json'});
const details = {
  ...{name: 'Trip.json', folder: 'folder0001'},
  ...{kind: 'ledger' as const, ledger: 'a'},
};
const save = (old: File, data: unknown, name = details.name) =>
  drive.upload({...details, name, old, body: body(data)});
const current = async () => (await drive.list())[0];
const content = async () =>
  JSON.parse(await google.live('ledger')[0].body.text());
beforeEach(async () => {
  google = new SimulatedDrive();
  drive = google.connect();
  await drive.upload({...details, body: body([])});
});

test('a save replaces the listed version, with its name', async () => {
  const saved = await save(await current(), ['Čaj – 1 €'], 'Put – čšž.json');
  expect(await content()).toEqual(['Čaj – 1 €']);
  expect(google.live('ledger')[0].name).toBe('Put – čšž.json');
  expect((await current()).sum).toBe(saved.sum);
});
test('an outdated save writes nothing', async () => {
  const old = await current();
  await save(old, ['first']);
  await expect(save(old, ['second'])).rejects.toThrow('Changed');
  expect(await content()).toEqual(['first']);
});
test('a save that lands between the check and the upload wins', async () => {
  const old = await current();
  google.during = () => save(old, ['first']);
  await expect(save(old, ['second'])).rejects.toThrow('Changed');
  expect(google.refused).toBe(1);
  expect(await content()).toEqual(['first']);
});
test('only one of ten simultaneous saves succeeds', async () => {
  const old = await current();
  const results = await Promise.allSettled(
    Array.from({length: 10}, (_, k) => save(old, [k])),
  );
  const won = results.flatMap((x, k) => (x.status === 'fulfilled' ? [k] : []));
  expect(won).toHaveLength(1);
  expect(await content()).toEqual(won);
  for (const x of results)
    if (x.status === 'rejected') expect(x.reason.message).toBe('Changed');
});
test('five devices that reload and repeat lose no change', async () => {
  async function device(name: string) {
    for (let n = 0; n < 4; n++)
      for (let done = false; !done;) {
        const file = await current();
        const now = await drive
          .download(file)
          .then(async (x) => JSON.parse(await x.text()))
          .catch(() => undefined);
        done =
          !!now &&
          (await save(file, [...now, name + n]).then(
            () => true,
            () => false,
          ));
      }
  }
  await Promise.all(['a', 'b', 'c', 'd', 'e'].map(device));
  const all: string[] = await content();
  expect(all).toHaveLength(20);
  expect(new Set(all).size).toBe(20);
});
test('an old copy from Drive is never used', async () => {
  await save(await current(), ['new']);
  google.behind = true;
  await expect(drive.download(await current())).rejects.toThrow('Changed');
  google.behind = false;
  expect(await (await drive.download(await current())).text()).toBe('["new"]');
});
test('a photo keeps its bytes', async () => {
  const bytes = Uint8Array.from({length: 256}, (_, x) => x);
  await drive.upload({
    ...{name: 'photo', folder: 'folder0001', kind: 'photo', ledger: 'a'},
    ...{hash: 'h', body: new Blob([bytes], {type: 'image/jpeg'})},
  });
  const photo = (await drive.list()).find((x) => x.kind === 'photo')!;
  const blob = await drive.download(photo);
  expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
});
