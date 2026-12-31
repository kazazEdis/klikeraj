import {createRoot} from 'react-dom/client';
import {act} from 'react';
import {expect, test, vi} from 'vitest';
import type {KnownInventory} from '../sync/inventories';
import {movedTo} from './DrivePanels';
import {empty, type State} from './register';
import {Sheets} from './Transfers';
import {settled, SharedFile} from './SharedFile';

const link = {
  ...{id: 'shared-0000001', folder: 'folder-0000001', files: {}},
  ...{version: '1', synced: '2027-01-02T08:00:00.000Z', place: 'file'},
};
const known = (sheet: string, was: string) =>
  ({sheet, link: was, placed: 2}) as KnownInventory;
async function buttons(data: State, moved?: string) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <SharedFile
        {...{data, moved, token: 'owner', drive: true}}
        run={() => {}}
        commit={async () => {}}
        setToken={() => {}}
        hint={() => ({resume: true, account: undefined})}
      />,
    ),
  );
  const found = [...host.querySelectorAll('button')].map((x) => x.textContent);
  await act(async () => root.unmount());
  return found;
}

const stored = vi.hoisted(() => ({known: undefined as unknown, fail: false}));
vi.mock('../sync/session', () => ({
  syncNow: async () => {
    if (stored.fail) throw Error('Not synced');
  },
}));
vi.mock('../sync/ledgers', () => ({
  readState: async () => ({inventories: {'': stored.known}}),
}));
vi.mock('./storage', () => ({
  backup: async () => {},
  readState: async () => ({revision: 'now'}),
  inventoryKey: () => '',
}));
test('a move first checks what the other devices did', async () => {
  const data = {...empty, revision: 'now'};
  await settled(data);
  stored.known = known('file:' + link.id, '');
  await expect(settled(data)).rejects.toThrow('Newer');
  const here = {...data, link};
  stored.known = known('', 'file:' + link.id);
  await expect(settled(here)).rejects.toThrow('Newer');
  await settled(here, true);
  stored.known = undefined;
  await expect(settled({...data, revision: 'old'})).rejects.toThrow('Newer');
  stored.fail = true;
  await expect(settled(data)).rejects.toThrow('Not synced');
});
test('a sheet that moved to another sheet keeps every choice', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  const root = createRoot(host);
  const moved = 'sheet-00000002';
  await act(async () =>
    root.render(
      <Sheets
        data={{...empty, link: {...link, id: 'sheet-00000001'}}}
        {...{moved, suggested: moved, token: 'owner', drive: true}}
        run={() => {}}
        commit={async () => {}}
        setToken={() => {}}
        hint={() => ({resume: true, account: undefined})}
      />,
    ),
  );
  expect(host.querySelector<HTMLInputElement>('form input')!.value).toContain(
    moved,
  );
  expect(host.querySelector('a')!.href).toContain('sheet-00000001');
  expect(host.textContent).toContain('Update linked sheet');
  await act(async () => root.unmount());
});
test('a device only follows a move made on another one', async () => {
  const here = 'file:' + link.id;
  expect(movedTo(here, known(here, here))).toBeUndefined();
  expect(movedTo(here, known('sheet-00000001', here))).toBe('sheet-00000001');
  // This browser moved it itself. The sync has not recorded that yet.
  expect(movedTo(here, known('', ''))).toBeUndefined();
  const data = {...empty, link};
  expect(await buttons(data, 'sheet-00000001')).toEqual([
    'Load from Google Sheets',
    'End Google session',
  ]);
  expect(await buttons(empty, here)).toEqual([
    'Open the shared inventory',
    'End Google session',
  ]);
  // Moved to the owner's own Drive.
  expect(await buttons(data, '')).toEqual([
    'Stop sharing',
    'End Google session',
  ]);
  expect(await buttons(data)).toContain('Move to a Google Sheet');
});
