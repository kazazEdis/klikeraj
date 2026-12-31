import {request} from '../google';
import {isObject} from '../model';
import {fileAt, listAccess, packed, type Resources} from './access';
import {change, erase, head, isRetired, retire} from './file';
import {reconcile} from './reconcile';
import type {Version} from './history';
import type {Link, State} from './register';
import {missing, storeOf} from './shared';

type Linked = State & {link: Link};
const title = 'Klikeraj – ';
const ending = '.json.gz';
// Until it passed its test with two real accounts, only an address with
// ?sharedfile offers to share an inventory through a file in Drive.
export const fileOffered = new URLSearchParams(location.search).has(
  'sharedfile',
);

// Coworkers who can still save in the old place would do so unnoticed.
async function alone(token: string, link: Resources) {
  const {members, broad} = await listAccess(token, link);
  if (broad || members.length) throw Error('Still shared');
}
async function leaving(token: string, data: State) {
  const {link} = data;
  if (!link) return async () => undefined;
  const store = storeOf(link);
  await alone(token, link);
  let {version} = link;
  if ((await store.version(token, link.id)) !== version) {
    // Google also counts changes that are not handoffs, such as a removed
    // coworker. Histories only grow, so the same length means nothing is new.
    const now = await store.pull(token, link.id, data.dirty ? undefined : data);
    if (now.link.count !== link.count) throw Error('Conflict');
    ({version} = now.link);
  }
  return async () => {
    if (!link.place) {
      if ((await store.version(token, link.id)) !== version)
        throw Error('Conflict');
      return;
    }
    // From here on nobody can save in the old file. Sheets have no such mark.
    if ((await head(token, link.id)).retired) throw Error('Moved');
    await retire(token, link.id, true);
    const reopen = () => retire(token, link.id, false).catch(() => {});
    const now = await head(token, link.id).catch(async (e) => {
      await reopen();
      throw e;
    });
    if (now.sum === version) return reopen;
    await reopen();
    throw Error('Conflict');
  };
}
type Keep = (next: State) => Promise<unknown>;
// Copies the inventory to a new place. The old one stays as it is, but an old
// file is closed. `keep` saves the result in this browser. If anything fails,
// the old file opens again, and the new one, which nobody knows yet, goes. A
// new sheet is left for its owner.
export async function move(
  token: string,
  data: State,
  place: 'file' | undefined,
  keep: Keep,
  name?: string,
): Promise<State> {
  const close = await leaving(token, data);
  const link = await storeOf({place}).publish(token, {
    ...data,
    link: undefined,
  });
  let reopen;
  try {
    if (place && name)
      await change(token, link.id, {name: title + name + ending});
    reopen = await close();
    const next = {...data, link, dirty: false};
    await keep(next);
    return next;
  } catch (e) {
    await reopen?.();
    if (place)
      for (const id of [link.id, link.folder])
        await erase(token, id).catch(() => {});
    throw e;
  }
}
// Back to the owner's personal sync, which merges and needs no shared place.
export async function stopSharing(
  token: string,
  data: State,
  keep: Keep,
): Promise<State> {
  const {link} = data;
  const next = {...data, link: undefined, dirty: true};
  // Another browser may have closed the file already. Then it stays closed.
  const closed = link?.place && (await head(token, link.id)).retired;
  const reopen = closed ? undefined : await (await leaving(token, data))();
  try {
    await keep(next);
  } catch (e) {
    await reopen?.();
    throw e;
  }
  return next;
}

type Remote = Awaited<ReturnType<ReturnType<typeof storeOf>['pull']>>;
// Puts the pending changes on top of the newest inventory. Returns nothing
// when both changed the same item.
function rebase(data: Linked, remote: Remote): State | undefined {
  const {link} = data;
  const edits = (data.rows ?? []).slice(link.count);
  const found = new Set(remote.data.rows.map((row) => row.id));
  // An earlier save may have arrived although its answer did not.
  const open = edits.findIndex((row) => !found.has(row.id));
  if (open < 0)
    return {...data, ...remote.data, link: remote.link, dirty: false};
  const count = (link.count ?? 0) + open;
  return reconcile({...data, link: {...link, count}}, remote).merged;
}
// Brings the owner's pending changes onto the newest shared inventory.
export async function catchUp(token: string, data: Linked) {
  const remote = await storeOf(data.link).pull(token, data.link.id);
  const state = rebase(
    {...data, link: copied(data, data.link, remote)},
    remote,
  );
  // Histories only grow. A shorter one must not replace this one.
  if (state && missing(data, state)) throw Error('Conflict');
  return state && {state, photos: remote.photos};
}
// Names the photo files of rows that arrived in the shared inventory. A move
// also puts them in another folder.
function copied(data: State, link: Link, remote: Remote): Link {
  const files = {...link.files};
  const now = new Map(remote.data.rows.map((row) => [row.id, row]));
  const images = (row?: Version) =>
    row ? [row.cover, row.photo, row.signature, ...(row.extra ?? [])] : [];
  for (const row of data.rows ?? []) {
    const other = images(now.get(row.id));
    images(row).forEach((key, i) => {
      const file = other[i];
      if (key && file) files[key] = file;
    });
  }
  return {...link, folder: remote.link.folder, files};
}
// Opens the inventory at an address. Tells when changes made in this browser
// are not in it and cannot be added.
export async function openAt(token: string, data: State, address: string) {
  const id = fileAt(address);
  const store = storeOf(id ? {place: 'file'} : {});
  const remote = await store.pull(token, id || address);
  const {photos} = remote;
  const {link} = data;
  let state: State | undefined;
  if (link && data.dirty)
    try {
      state = rebase({...data, link: copied(data, link, remote)}, remote);
    } catch (e) {
      // The two do not share a history.
      if (!(e instanceof Error) || e.message !== 'Conflict') throw e;
    }
  state ??= {...data, ...remote.data, link: remote.link, dirty: false};
  // This also finds handoffs that reached only the place it left.
  const loses = data.rows ? missing(data, state) : !!data.tools.length;
  return {state, photos, loses};
}
// Shared files of this account, newest first. Klikeraj only sees its own.
export async function sharedFiles(token: string) {
  const query = new URLSearchParams({
    q: `mimeType='${packed}' and 'me' in owners and trashed=false`,
    fields: 'files(id,name,modifiedTime,shared,appProperties)',
    orderBy: 'modifiedTime desc',
    pageSize: '100',
  });
  const found: unknown = await (
    await request(token, 'https://www.googleapis.com/drive/v3/files?' + query)
  ).json();
  if (!isObject(found) || !Array.isArray(found.files)) throw Error('Response');
  type Found = {id: string; name: string; modifiedTime: string};
  return (found.files as (Found & {shared: boolean; appProperties?: object})[])
    .filter(
      (x) => !isRetired(x.appProperties) && !x.name.includes('save check'),
    )
    .map(({id, name, modifiedTime, shared}) => ({
      ...{id, modifiedTime, shared},
      name: name.replace(title, '').replace(ending, ''),
    }));
}
