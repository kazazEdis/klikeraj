import {beforeEach, expect, test, vi} from 'vitest';
import {addressOf, fileAt, invite, revoke} from './access';
import {erase, retire} from './file';
import {upgrade, project} from './history';
import * as moves from './moves';
import {catchUp, openAt, sharedFiles} from './moves';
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
import {SimulatedFile} from './simulatedFile';

vi.mock('idb-keyval', () => ({
  createStore: () => async () => undefined,
  get: async (key: string) =>
    key.includes('p1') ? 'data:image/jpeg;base64,/9j/AAAA' : undefined,
  set: async () => undefined,
}));
let sheet: SimulatedSheet;
let file: SimulatedFile;
let own: State;
// One Google with both: the sheet by its ID, everything else in Drive.
beforeEach(() => {
  sheet = new SimulatedSheet();
  const sheets = globalThis.fetch;
  file = new SimulatedFile();
  const drive = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, options?: RequestInit) =>
    /sheets\.googleapis|files\/sheet/.test(url)
      ? sheets(url, options)
      : drive(url, options),
  );
  const tools = parseTools('Tag,Model,Serial\n1,Drill,a\n2,Saw,b');
  own = {...empty, ...project(upgrade({...empty, tools})), dirty: true};
});
// The stand-in FileReader of the tests cannot read the downloaded photos.
vi.stubGlobal(
  'FileReader',
  class {
    result = 'data:image/jpeg;base64,/9j/AAAA';
    onload = () => {};
    readAsDataURL() {
      queueMicrotask(() => this.onload());
    }
  },
);
const token = 'owner';
const kept = async () => {};
const move = (
  who: string,
  data: State,
  place?: 'file',
  name?: string,
  keep: () => Promise<void> = kept,
) => moves.move(who, data, place, keep, name);
const stopSharing = (who: string, data: State, keep = kept) =>
  moves.stopSharing(who, data, keep);
const guest = 'ana@example.com';
let clock = Date.parse('2027-01-02T08:00:00Z');
function lend<T extends State>(from: T, tag: string, person: string): T {
  const tool = from.tools.find((x) => x.tag === tag)!;
  const time = new Date((clock += 1000)).toISOString();
  const check = {time, condition: 'Good' as const, note: '', photo: ''};
  return {...from, ...handoff(from, tool, person, check, false)};
}
async function coworker(link: Link, tag: string) {
  const store = storeOf(link);
  const now = await store.pull(guest, link.id, undefined, link.folder);
  const from = {...empty, ...now.data, link: now.link};
  return send(
    ...([guest, from, lend(from, tag, 'Ana'), new Map()] as const),
    async () => {},
    () => true,
  );
}
const holders = (state: Pick<State, 'tools' | 'loans'>) =>
  [...openLoans(state)].map(([tag, x]) => tag + ':' + x.worker).sort();
async function read(link: Link) {
  return holders((await storeOf(link).pull(token, link.id)).data);
}
const pending = async (state: State, tag: string) => {
  const next = lend(state, tag, 'Ivo');
  const {evolve} = await import('./history');
  return {
    ...next,
    ...project(evolve(state, next)),
    link: state.link!,
    dirty: true,
  };
};

test('an inventory moves to a file, to a sheet and back with its history', async () => {
  const first = await move(token, own, 'file');
  expect(first.link?.place).toBe('file');
  const lent = await pending(first, '1');
  const link = await storeOf(first.link!).publish(token, lent);
  const second = await move(token, {...lent, link});
  expect(second.link?.place).toBeUndefined();
  expect(await read(second.link!)).toEqual(['1:Ivo']);
  const third = await move(token, second, 'file');
  expect(await read(third.link!)).toEqual(['1:Ivo']);
  const {state} = await openAt(token, empty, addressOf(third.link));
  expect(
    (await openAt(token, {...empty, rows: []}, addressOf(third.link))).loses,
  ).toBe(false);
  expect(state.rows!.map((x) => x.id)).toEqual(lent.rows!.map((x) => x.id));
});
test('nobody can save in a file that the inventory left', async () => {
  const shared = await move(token, own, 'file');
  const link = shared.link!;
  const other = await pending(shared, '1');
  const full = async () => {
    throw Error('Full');
  };
  const before = file.files.size;
  // This browser could not save the result, so the file stays in use.
  await expect(stopSharing(token, shared, full)).rejects.toThrow('Full');
  await expect(move(token, shared, 'file', undefined, full)).rejects.toThrow(
    'Full',
  );
  expect(file.files.size).toBe(before);
  expect(await sharedFiles(token)).toHaveLength(1);
  await stopSharing(token, shared);
  // Another browser can leave too. If it fails, the file stays closed.
  await expect(stopSharing(token, other, full)).rejects.toThrow('Full');
  await expect(storeOf(link).publish(token, other)).rejects.toThrow('Moved');
  await expect(openAt(token, empty, addressOf(link))).rejects.toThrow('Moved');
  await expect(move(token, shared)).rejects.toThrow('Moved');
  expect(await sharedFiles(token)).toEqual([]);
  expect((await stopSharing(token, other)).dirty).toBe(true);
  await retire(token, link.id, false);
  // A handoff arrives just before the file closes.
  const plain = globalThis.fetch;
  let late = true;
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => {
    if (late && String(options?.body).includes('Retired')) {
      late = false;
      await storeOf(link).publish(token, other);
    }
    return plain(url, options);
  });
  await expect(stopSharing(token, shared)).rejects.toThrow('Conflict');
  expect(await read(link)).toEqual(['1:Ivo']);
});
test('an unchanged item saved again does not hide a lost handoff', async () => {
  const shared = await move(token, own, 'file');
  const link = shared.link!;
  const old = file.files.get(link.id)!.body;
  const next = await pending(shared, '1');
  const saved = {...next, link: await storeOf(link).publish(token, next)};
  file.files.get(link.id)!.body = old;
  await expect(catchUp(token, saved)).rejects.toThrow('Conflict');
});
test('nothing moves while coworkers can still save in the old place', async () => {
  const shared = await move(token, own, 'file');
  await invite(token, shared.link!, guest);
  await expect(move(token, shared)).rejects.toThrow('Still shared');
  await expect(stopSharing(token, shared)).rejects.toThrow('Still shared');
  await revoke(token, shared.link!, guest);
  expect(await stopSharing(token, shared)).toMatchObject({
    ...{link: undefined, dirty: true},
  });
  const inSheet = await move(token, own);
  sheet.members = [guest];
  await expect(move(token, inSheet, 'file')).rejects.toThrow('Still shared');
});
test('an unseen handoff in the old place stops the move and leaves no file', async () => {
  const inSheet = await move(token, own);
  const before = file.files.size;
  // Google also counts changes that add no handoff.
  sheet.version++;
  const moved = await move(token, inSheet, 'file');
  await erase(token, moved.link!.id);
  await erase(token, moved.link!.folder);
  sheet.version--;
  // A handoff can also arrive while the new file is being made.
  const plain = globalThis.fetch;
  let late = true;
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => {
    if (late && options?.method === 'PUT') {
      late = false;
      await storeOf({}).publish(token, await pending(inSheet, '1'));
    }
    return plain(url, options);
  });
  await expect(move(token, inSheet, 'file')).rejects.toThrow('Conflict');
  await expect(move(token, inSheet, 'file')).rejects.toThrow('Conflict');
  expect(file.files.size).toBe(before);
});
test('the owner keeps pending changes when a coworker was faster', async () => {
  const shared = await move(token, own, 'file');
  const link = shared.link!;
  await invite(token, link, guest);
  const mine = await pending(shared, '1');
  await coworker(link, '2');
  await expect(storeOf(link).publish(token, mine)).rejects.toThrow('Conflict');
  const {state} = (await catchUp(token, mine))!;
  expect(state.dirty).toBe(true);
  await storeOf(link).publish(token, state);
  expect(await read(link)).toEqual(['1:Ivo', '2:Ana']);
  // The answer to that save may be lost. It must not be added again.
  const again = (await catchUp(token, mine))!;
  expect(again.state.dirty).toBe(false);
  expect(again.state.rows).toHaveLength(4);
});
test('an answer lost before the next change is no conflict', async () => {
  const shared = await move(token, own, 'file');
  const {evolve} = await import('./history');
  const time = '2027-01-01T08:00:00.000Z';
  const check = {time, condition: 'Good' as const, note: '', photo: 'p1'};
  const lent = handoff(shared, shared.tools[0], 'Ivo', check, false);
  const one = {
    ...shared,
    ...project(evolve(shared, {...shared, ...lent})),
    link: shared.link!,
  };
  await storeOf(shared.link!).publish(token, one);
  const two = await pending(one, '2');
  const {state} = (await catchUp(token, two))!;
  await storeOf(shared.link!).publish(token, state);
  expect(await read(shared.link!)).toEqual(['1:Ivo', '2:Ivo']);
});
test('a second device follows a move and brings its pending changes', async () => {
  const time = '2027-01-01T08:00:00.000Z';
  const check = {time, condition: 'Good' as const, note: '', photo: 'p1'};
  const register = handoff(own, own.tools[0], 'Eva', check, false);
  const {evolve} = await import('./history');
  const lent = {...own, ...project(evolve(own, {...own, ...register}))};
  const phone = await move(token, lent);
  const laptop = await pending(phone, '2');
  const link = (await move(token, phone, 'file')).link!;
  const found = await openAt(token, laptop, addressOf(link));
  expect(found.loses).toBe(false);
  expect(found.state.dirty).toBe(true);
  await storeOf(link).publish(token, found.state);
  expect(await read(link)).toEqual(['1:Eva', '2:Ivo']);
  // Without a common place it can only replace them, and must say so.
  const apart = await openAt(
    token,
    {...laptop, link: undefined},
    addressOf(link),
  );
  expect(apart.loses).toBe(false);
  const alone = await pending(phone, '2');
  expect(
    (await openAt(token, {...alone, link: undefined}, addressOf(link))).loses,
  ).toBe(true);
});
test('a handoff that reached only the old place is not dropped quietly', async () => {
  const phone = await move(token, own);
  const {link} = await move(token, phone, 'file');
  const late = await pending(phone, '1');
  const laptop = {...late, link: await storeOf({}).publish(token, late)};
  // Saving an item without a change marks the inventory as changed too.
  for (const dirty of [true, false])
    expect(
      (await openAt(token, {...laptop, dirty}, addressOf(link))).loses,
    ).toBe(true);
});
test('the owner can find a shared inventory again', async () => {
  const {link} = await move(token, own, 'file', 'Tools');
  expect((await sharedFiles(token)).map((x) => [x.id, x.name])).toEqual([
    [link!.id, 'Tools'],
  ]);
  expect(await sharedFiles(guest)).toEqual([]);
});
test('the owner decides when both changed the same item', async () => {
  const shared = await move(token, own, 'file');
  await invite(token, shared.link!, guest);
  const mine = await pending(shared, '1');
  await coworker(shared.link!, '1');
  expect(await catchUp(token, mine)).toBeUndefined();
  expect(await read(shared.link!)).toEqual(['1:Ana']);
  const latest = await openAt(token, mine, addressOf(shared.link));
  expect(latest.loses).toBe(true);
  expect(holders(latest.state)).toEqual(['1:Ana']);
});
test('sheets keep the address that older versions know', () => {
  expect(addressOf()).toBe('');
  expect(addressOf({id: 'sheet-1'})).toBe('sheet-1');
  expect(fileAt(addressOf({id: 'one', place: 'file'}))).toBe('one');
  expect(fileAt('sheet-1')).toBe('');
});
