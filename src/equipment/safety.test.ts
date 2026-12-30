import {afterEach, expect, it, vi} from 'vitest';
import {dailyBackup, inspectEvidence, rotation, toggleRotation} from './safety';
import {empty} from './register';

const records = vi.hoisted(() => new Map<string, unknown>());
vi.mock('idb-keyval', () => ({
  get: async (key: string) => records.get(key),
  set: async (key: string, value: unknown) => records.set(key, value),
}));
vi.mock('./storage', () => ({archive: async () => 'test'}));
vi.mock('./access', () => ({requireOwner: vi.fn(), fileId: /^[\w-]{10,150}$/}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  records.clear();
});
const link = {
  id: 'sheet-00000001',
  folder: 'folder-0000001',
  files: {},
  version: '1',
  synced: '',
};
it('rotates three private owner archives only once per day and refuses shared targets', async () => {
  vi.useFakeTimers();
  let shared = false;
  const uploads: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (init.method === 'PUT') {
      const id = url.split('/').pop()!;
      uploads.push(id);
      return Response.json({id, ownedByMe: true, shared: false, size: '4'});
    }
    if (!init.method)
      return Response.json({
        ownedByMe: true,
        shared,
        trashed: false,
        appProperties: {inventoryBackup: link.id},
      });
    const id =
      init.method === 'PATCH'
        ? new URL(url).pathname.split('/').pop()
        : 'backup-file-' + uploads.length;
    return new Response(null, {
      headers: {Location: 'https://www.googleapis.com/upload/' + id},
    });
  });
  const run = () => dailyBackup('test', {...empty, link});
  await run();
  expect(uploads).toEqual([]);
  await toggleRotation(link.id, true);
  for (let i = 0; i < 4; i++) {
    vi.setSystemTime(new Date(2026, 1, i + 1));
    await run();
    await run();
  }
  expect(uploads).toEqual([
    'backup-file-0',
    'backup-file-1',
    'backup-file-2',
    'backup-file-0',
  ]);
  expect((await rotation(link.id)).ids).toEqual(uploads.slice(1));
  shared = true;
  vi.setSystemTime(new Date(2026, 1, 6));
  await expect(run()).rejects.toThrow();
  expect(uploads).toHaveLength(4);
});
it('counts unique evidence files separately from inaccessible items', async () => {
  vi.stubGlobal('fetch', async (url: string) =>
    url.includes('lost')
      ? new Response(null, {status: 404})
      : Response.json({ownedByMe: false, parents: [link.folder]}),
  );
  expect(
    await inspectEvidence('test', {
      ...link,
      files: {a: 'employee-photo', b: 'employee-photo', c: 'lost-photo-01'},
    }),
  ).toEqual({external: 1, unavailable: 1, total: 2});
});
