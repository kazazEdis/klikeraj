import {isObject} from '../model';

import type {Link} from './register';

// The type of a shared inventory kept as a compressed file in Drive.
export const packed = 'application/gzip';
export const fileId = /^[\w-]{10,150}$/;
export function sheetId(input: string) {
  const id =
    input
      .trim()
      .match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/)?.[1] ??
    input.trim();
  if (!fileId.test(id)) throw Error('Invalid URL');
  return id;
}

// How the owner's devices tell each other where an inventory is kept. Sheets
// were first, so they are named by their ID alone.
const prefix = 'file:';
export const addressOf = (link?: Pick<Link, 'id' | 'place'>) =>
  link ? (link.place ? prefix : '') + link.id : '';
export const fileAt = (address = '') =>
  address.startsWith(prefix) ? address.slice(prefix.length) : '';

const drive = 'https://www.googleapis.com/drive/v3/files/';
export type Resources = Pick<Link, 'id' | 'folder' | 'place'>;
export type Resource = 'id' | 'folder';
const resources: Resource[] = ['id', 'folder'];
interface Member {
  email: string;
  editable: boolean;
  id?: string;
  folder?: string;
}
export interface AccessList {
  members: Member[];
  broad: boolean;
}
const roles = ['owner', 'writer', 'reader', 'commenter'];

async function api(
  token: string,
  id: string,
  path: string,
  method = 'GET',
  body?: object,
): Promise<unknown> {
  const result = await fetch(drive + sheetId(id) + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      ...(body ? {'Content-Type': 'application/json'} : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  });
  if (!result.ok) throw Error(String(result.status));
  return result.status === 204 ? undefined : result.json();
}
export async function inspectResource(
  token: string,
  id: string,
  kind: Resource,
  place?: string,
) {
  const item = await api(
    token,
    id,
    '?fields=ownedByMe,trashed,mimeType,capabilities(canEdit,canAddChildren)',
  );
  if (
    !isObject(item) ||
    item.trashed !== false ||
    item.mimeType !==
      (kind === 'folder'
        ? 'application/vnd.google-apps.folder'
        : place
          ? packed
          : 'application/vnd.google-apps.spreadsheet') ||
    !isObject(item.capabilities)
  )
    throw Error('Unavailable');
  if (item.capabilities[kind === 'id' ? 'canEdit' : 'canAddChildren'] !== true)
    throw Error('403');
  return item.ownedByMe === true;
}
export async function listAccess(
  token: string,
  link: Resources,
): Promise<AccessList> {
  const users = new Map<string, Member>();
  let broad = false;
  for (const resource of resources) {
    const file = link[resource];
    if (!(await inspectResource(token, file, resource, link.place)))
      throw Error('Owner only');
    let page = '';
    do {
      const result = await api(
        token,
        file,
        '/permissions?fields=nextPageToken,permissions(id,type,emailAddress,role,deleted)&pageSize=100' +
          page,
      );
      if (!isObject(result) || !Array.isArray(result.permissions))
        throw Error('Unavailable');
      for (const record of result.permissions) {
        if (!isObject(record) || record.deleted || record.role === 'owner')
          continue;
        if (
          record.type !== 'user' ||
          typeof record.emailAddress !== 'string' ||
          typeof record.id !== 'string' ||
          !roles.includes(String(record.role))
        ) {
          broad = true;
          continue;
        }
        const email = record.emailAddress.toLowerCase();
        const member = users.get(email) ?? {email, editable: true};
        member.editable &&= record.role === 'writer';
        member[resource] = record.id;
        users.set(email, member);
      }
      page =
        typeof result.nextPageToken === 'string'
          ? '&pageToken=' + encodeURIComponent(result.nextPageToken)
          : '';
    } while (page);
  }
  return {members: [...users.values()], broad};
}

function remove(token: string, file: string, permission: string) {
  return api(
    token,
    file,
    '/permissions/' + encodeURIComponent(permission),
    'DELETE',
  );
}
export async function invite(token: string, link: Resources, email: string) {
  const address = email.toLowerCase().trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw Error('Invalid email');
  const list = await listAccess(token, link);
  if (list.broad || list.members.some((x) => x.email === address))
    throw Error('Review access');
  // Prevent editors from granting other accounts access to these two resources.
  for (const resource of resources) {
    const updated = await api(
      token,
      link[resource],
      '?fields=writersCanShare',
      'PATCH',
      {writersCanShare: false},
    );
    if (!isObject(updated) || updated.writersCanShare !== false)
      throw Error('Review access');
  }
  const granted: {file: string; permission: string}[] = [];
  try {
    for (const resource of resources) {
      const file = link[resource];
      const permission = await api(
        token,
        file,
        '/permissions?sendNotificationEmail=false&fields=id,type,role',
        'POST',
        {type: 'user', role: 'writer', emailAddress: address},
      );
      if (!isObject(permission) || typeof permission.id !== 'string')
        throw Error('Incomplete');
      granted.push({file, permission: permission.id});
      if (permission.type !== 'user' || permission.role !== 'writer')
        throw Error('Incomplete');
    }
  } catch {
    await Promise.allSettled(
      granted.map((x) => remove(token, x.file, x.permission)),
    );
    throw Error('Incomplete');
  }
}
export async function revoke(token: string, link: Resources, email: string) {
  const member = (await listAccess(token, link)).members.find(
    (x) => x.email === email,
  );
  if (!member) throw Error('Review access');
  // Try both deletions even if one of the grants has become inherited.
  const changes = await Promise.allSettled(
    resources.map((resource) => {
      const permission = member[resource];
      return permission
        ? remove(token, link[resource], permission)
        : Promise.resolve();
    }),
  );
  const after = await listAccess(token, link);
  if (
    changes.some((x) => x.status === 'rejected') ||
    after.members.some((x) => x.email === email)
  )
    throw Error('Incomplete');
}

export function inviteUrl(link: Resources, lang: string) {
  const url = new URL(
    lang === 'hr' ? '/hr/inventory-tracker/' : '/inventory-tracker/',
    location.origin,
  );
  url.hash = 'team=' + sheetId(link.id) + '.' + sheetId(link.folder);
  if (link.place) url.hash += '.' + link.place;
  return url.href;
}
export function teamLink(hash: string): Resources {
  const match = /^#team=([\w-]{10,150})\.([\w-]{10,150})(?:\.(file))?$/.exec(
    hash,
  );
  if (!match || match[1] === match[2]) throw Error('Invalid invitation');
  return {
    id: match[1],
    folder: match[2],
    ...(match[3] && {place: match[3]}),
  };
}

export async function requireOwner(token: string, link: Resources) {
  const owned = await Promise.all(
    resources.map((key) => inspectResource(token, link[key], key, link.place)),
  );
  if (!owned.every(Boolean)) throw Error('Owner only');
}
