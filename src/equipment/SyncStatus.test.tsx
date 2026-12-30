import {afterEach, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, renderHook} from '@testing-library/react';
import {changedTool, SyncStatus, useSheetCheck} from './SyncStatus';
import {empty, parseTools} from './register';
import {upgrade} from './history';

const link = {
  id: 'sheet-00000001',
  folder: 'folder-0000001',
  files: {},
  version: '1',
  synced: '2026-03-01T10:00:00.000Z',
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('starts the check on press and reuses it on click only for the same control', async () => {
  const fetch = vi.fn(async () => Response.json({version: '1'}));
  vi.stubGlobal('fetch', fetch);
  const {result} = renderHook(() => useSheetCheck('token', link));
  const button = document.createElement('button');
  result.current.prepare({
    currentTarget: button,
    isPrimary: true,
    button: 0,
  } as React.PointerEvent<HTMLButtonElement>);
  expect(fetch).toHaveBeenCalledOnce();
  expect(await result.current.read(button)).toBe('1');
  expect(fetch).toHaveBeenCalledOnce();
  await result.current.read();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('distinguishes successful checks from offline, paused and signed-out states', () => {
  const refresh = vi.fn();
  const props = {link, time: link.synced, refresh};
  const view = render(<SyncStatus {...props} />);
  expect(view.getByRole('status').textContent).toBe('Connected');
  fireEvent.click(view.getByRole('button'));
  expect(refresh).toHaveBeenCalledOnce();
  view.rerender(<SyncStatus {...props} error="Connection failed" />);
  expect(view.getByRole('status').textContent).toBe('Sync paused');
  expect(view.container.querySelector('time')?.dateTime).toBe(link.synced);
  view.rerender(<SyncStatus {...props} online={false} pending={2} />);
  expect(view.getByRole('status').textContent).toBe('Offline');
  expect(view.container.textContent).toContain('Pending changes 2');
  expect(view.getByRole('button').hasAttribute('disabled')).toBe(true);
  view.rerender(<SyncStatus {...props} signedIn={false} />);
  expect(view.getByRole('button').textContent).toContain('Sign in');
});

it('invalidates an edit only when the chosen tool or register changed', () => {
  const tools = parseTools('Tag,Model,Serial\n01,Drill,123\n02,Saw,456');
  const before = {...empty, link, tools, rows: upgrade({...empty, tools})};
  const after = {
    ...before,
    rows: before.rows.map((row) =>
      row.tag === '01' ? {...row, id: 'other'} : row,
    ),
  };
  expect(changedTool(before, after, '01')).toBe(true);
  expect(changedTool(before, after, '02')).toBe(false);
  expect(changedTool(before, {...after, link: undefined}, '02')).toBe(true);
});
