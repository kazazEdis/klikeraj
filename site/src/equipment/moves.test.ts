import {beforeEach, expect, test, vi} from 'vitest';
import {addressOf, fileAt, invite, revoke} from './access';
import {upgrade, project} from './history';
import {catchUp, move, openFile, stopSharing} from './moves';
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
  get: async () => undefined,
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
const token = 'owner';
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
  return {...next, ...project(evolve(state, next)), link: state.link!};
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
  const {data} = await openFile(token, third.link!.id);
  expect(data.rows.map((x) => x.id)).toEqual(lent.rows!.map((x) => x.id));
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
  sheet.version++;
  await expect(move(token, inSheet, 'file')).rejects.toThrow('Conflict');
  // It can also arrive while the new file is being made.
  sheet.version--;
  const plain = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, options?: RequestInit) => {
    if (options?.method === 'PUT') sheet.version++;
    return plain(url, options);
  });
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
test('the owner decides when both changed the same item', async () => {
  const shared = await move(token, own, 'file');
  await invite(token, shared.link!, guest);
  const mine = await pending(shared, '1');
  await coworker(shared.link!, '1');
  expect(await catchUp(token, mine)).toBeUndefined();
  expect(await read(shared.link!)).toEqual(['1:Ana']);
});
test('sheets keep the address that older versions know', () => {
  expect(addressOf()).toBe('');
  expect(addressOf({id: 'sheet-1'})).toBe('sheet-1');
  expect(fileAt(addressOf({id: 'one', place: 'file'}))).toBe('one');
  expect(fileAt('sheet-1')).toBe('');
});
