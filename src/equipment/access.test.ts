import {afterEach, expect, it, vi} from 'vitest';
import {
  invite,
  inviteUrl,
  listAccess,
  requireOwner,
  revoke,
  teamLink,
} from './access';

const link = {id: 'sheet-00000001', folder: 'folder-0000001'};
const email = 'employee@example.com';
afterEach(() => {
  vi.unstubAllGlobals();
});

function drive() {
  const permissions = new Map<string, object>();
  const disabled = new Set<string>();
  const reject = new Set<string>();
  const owned = new Set(Object.values(link));
  vi.stubGlobal('fetch', async (input: string, options: RequestInit) => {
    const url = new URL(input);
    const id = url.pathname.split('/')[4];
    const method = options.method;
    if (reject.has(method + id)) return new Response(null, {status: 403});
    if (method === 'PATCH') {
      expect(JSON.parse(String(options.body))).toEqual({
        writersCanShare: false,
      });
      disabled.add(id);
      return Response.json({writersCanShare: false});
    }
    if (method === 'POST') {
      expect(disabled.size).toBe(2);
      expect(url.searchParams.get('sendNotificationEmail')).toBe('false');
      const grant = JSON.parse(String(options.body));
      expect(grant).toEqual({
        type: 'user',
        role: 'writer',
        emailAddress: email,
      });
      permissions.set(id, {...grant, id: 'permission-' + id});
      return Response.json(permissions.get(id));
    }
    if (method === 'DELETE') {
      expect(url.pathname.endsWith('/permissions/permission-' + id)).toBe(true);
      permissions.delete(id);
      return new Response(null, {status: 204});
    }
    if (url.pathname.endsWith('/permissions'))
      return Response.json({
        permissions: permissions.has(id) ? [permissions.get(id)] : [],
      });
    return Response.json({
      ownedByMe: owned.has(id),
      trashed: false,
      mimeType:
        'application/vnd.google-apps.' +
        (id === link.id ? 'spreadsheet' : 'folder'),
      capabilities: {canEdit: true, canAddChildren: true},
    });
  });
  return {permissions, reject, owned, disabled};
}

it('keeps only file identifiers in the localized invitation fragment', () => {
  const url = new URL(inviteUrl(link, 'hr'));
  expect(url.pathname).toBe('/hr/inventory-tracker/');
  expect(url.search).toBe('');
  expect(teamLink(url.hash)).toEqual(link);
  expect(() => teamLink(url.hash + '&token=1')).toThrow();
  expect(() => teamLink('#team=' + link.id + '.' + link.id)).toThrow();
});
it('requires ownership of both files to share or load a personal copy', async () => {
  const {owned, disabled} = drive();
  owned.delete(link.folder);
  await expect(invite('token', link, email)).rejects.toThrow('Owner only');
  await expect(requireOwner('token', link)).rejects.toThrow('Owner only');
  expect(disabled.size).toBe(0);
});
it('blocks broad sharing and preserves existing permissions', async () => {
  const {permissions, disabled} = drive();
  permissions.set(link.folder, {type: 'anyone', role: 'reader'});
  await expect(invite('token', link, email)).rejects.toThrow('Review access');
  expect(disabled.size).toBe(0);
});
it('pairs the grants, prevents duplicates and removes both', async () => {
  const {permissions} = drive();
  await invite('token', link, email.toUpperCase());
  expect((await listAccess('token', link)).members).toEqual([
    {
      email,
      editable: true,
      id: 'permission-' + link.id,
      folder: 'permission-' + link.folder,
    },
  ]);
  await expect(invite('token', link, email)).rejects.toThrow('Review access');
  await revoke('token', link, email);
  expect(permissions.size).toBe(0);
});
it('rolls back the first permission if the second fails', async () => {
  const {permissions, reject} = drive();
  reject.add('POST' + link.folder);
  await expect(invite('token', link, email)).rejects.toThrow('Incomplete');
  expect(permissions.size).toBe(0);
});
it('still revokes the folder if removing spreadsheet access fails', async () => {
  const {permissions, reject} = drive();
  await invite('token', link, email);
  reject.add('DELETE' + link.id);
  await expect(revoke('token', link, email)).rejects.toThrow('Incomplete');
  expect([...permissions.keys()]).toEqual([link.id]);
});

it('accepts printed and current tool labels but rejects unrelated links', async () => {
  const {decodeTag} = await import('./Field');
  for (const path of ['equipment', 'inventory-tracker']) {
    expect(
      decodeTag('https://klikeraj.com/' + path + '/#tag=Drill%20%2301'),
    ).toBe('Drill #01');
  }
  expect(
    decodeTag('https://example.org/inventory-tracker/#tag=01'),
  ).toBeUndefined();
  expect(decodeTag('https://klikeraj.com/equipment/#tag=%')).toBeUndefined();
});
