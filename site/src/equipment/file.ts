import {request} from '../google';
import {isObject} from '../model';
import {digest} from '../sync/digest';
import {packed, requireOwner} from './access';
import {
  collect,
  createFile,
  createFolder,
  parseSheet,
  checkHistory,
  upload,
} from './google';
import {columns, tableRows, upgrade} from './history';
import {photoKeys} from './register';
import type {Store} from './shared';

// A shared inventory in one compressed file in the owner's Drive. It holds the
// same table as the Google Sheet, so both are checked by the same code.
const format = 'klikeraj-shared-inventory-v1';
const files = 'https://www.googleapis.com/drive/v3/files';
// Only the older interface refuses a save based on an outdated version.
const older = 'https://www.googleapis.com/drive/v2/files';
const paused = 'klikerajPaused';
// The inventory was moved or is no longer shared. Nobody may save here again.
const retired = 'klikerajRetired';

function squeeze(
  content: BodyInit,
  stream: CompressionStream | DecompressionStream,
) {
  return new Response(new Response(content).body!.pipeThrough(stream));
}
export async function pack(rows: string[][], folder: string) {
  const text = JSON.stringify({format, folder, rows});
  const zip = squeeze(text, new CompressionStream('gzip'));
  return new Uint8Array(await zip.arrayBuffer());
}
export async function unpack(content: ArrayBuffer) {
  try {
    const raw = squeeze(content, new DecompressionStream('gzip'));
    const data: unknown = await raw.json();
    if (
      !isObject(data) ||
      data.format !== format ||
      typeof data.folder !== 'string'
    )
      throw Error();
    return parseSheet({valueRanges: [{values: data.rows}]}, data.folder);
  } catch {
    throw Error('Layout');
  }
}
export const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

// One answer holds the version tag, the checksum and the pause note, so they
// always belong together.
export async function head(token: string, id: string) {
  const data: unknown = await (
    await request(
      token,
      older + '/' + id + '?fields=id,etag,sha256Checksum,properties(key,value)',
    )
  ).json();
  if (
    !isObject(data) ||
    typeof data.etag !== 'string' ||
    !data.etag ||
    typeof data.sha256Checksum !== 'string' ||
    !data.sha256Checksum
  )
    throw Error('Response');
  const {properties} = data;
  const has = (key: string) =>
    Array.isArray(properties) &&
    properties.some((x) => x?.key === key && x.value === '1');
  return {
    etag: data.etag,
    sum: data.sha256Checksum,
    paused: has(paused),
    retired: has(retired),
  };
}
// Answers false when someone else has saved since `etag` was read.
export async function replace(
  token: string,
  id: string,
  etag: string,
  body: BlobPart,
) {
  const response = await fetch(
    older.replace('/drive/', '/upload/drive/') +
      '/' +
      id +
      '?uploadType=media&fields=id',
    {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': packed,
        'If-Match': etag,
      },
      body: new Blob([body], {type: packed}),
      signal: AbortSignal.timeout(60000),
    },
  );
  if (response.status === 412) return false;
  if (!response.ok) throw Error(String(response.status));
  return true;
}
export async function erase(token: string, id: string) {
  const response = await fetch(files + '/' + id, {
    method: 'DELETE',
    headers: {Authorization: 'Bearer ' + token},
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok && response.status !== 404)
    throw Error(String(response.status));
}

// Google does not document that it refuses outdated saves. This tries one on
// a throwaway file. Only an accepted outdated save means that shared saving is
// no longer safe. Any other failure proves nothing, so it throws.
export async function savesAreSafe(token: string) {
  const text = (value: string) => new TextEncoder().encode(value);
  const id = await createFile(
    token,
    {name: 'Klikeraj – save check', mimeType: packed},
    text('first'),
    packed,
  );
  try {
    const {etag} = await head(token, id);
    if (!(await replace(token, id, etag, text('second'))))
      throw Error('Changed');
    if (await replace(token, id, etag, text('outdated'))) return false;
    return (await head(token, id)).sum !== (await digest('outdated'));
  } finally {
    await erase(token, id).catch(() => {});
  }
}
export const pause = (token: string, id: string, value: boolean) =>
  change(token, id, {appProperties: {[paused]: value ? '1' : null}});
export const retire = (token: string, id: string, value: boolean) =>
  change(token, id, {appProperties: {[retired]: value ? '1' : null}});
export const isRetired = (properties: unknown) =>
  isObject(properties) && properties[retired] === '1';
export async function change(token: string, id: string, body: object) {
  const response = await fetch(files + '/' + id + '?fields=id', {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw Error(String(response.status));
}

export const file: Store = {
  attempts: 10,
  // A retired file counts as changed, so that every browser looks at it.
  version: async (token, id) => {
    const now = await head(token, id);
    return (now.retired ? retired : '') + now.sum;
  },
  async check(token, link) {
    const key = 'klikeraj-save-check/' + link.id;
    const today = new Date().toISOString().slice(0, 10);
    if (localStorage.getItem(key) === today) return;
    const safe = await savesAreSafe(token);
    // The note also stops coworkers, whose browsers do not run the check.
    if ((await head(token, link.id)).paused === safe)
      await pause(token, link.id, !safe);
    if (!safe) throw Error('Paused');
    localStorage.setItem(key, today);
  },
  async pull(token, id, previous, teamFolder) {
    let sum = '';
    let content: ArrayBuffer | undefined;
    // Drive can return an old copy for a moment. Using it would undo a change.
    for (let attempt = 0; attempt < 4 && !content; attempt++) {
      if (attempt) await wait(300 * 2 ** attempt * Math.random());
      const now = await head(token, id);
      if (now.retired) throw Error('Moved');
      ({sum} = now);
      const response = await request(token, files + '/' + id + '?alt=media');
      const found = await response.arrayBuffer();
      if ((await digest(new Blob([found]))) === sum) content = found;
    }
    if (!content) throw Error('Conflict');
    const incoming = await unpack(content);
    const {data, folder} = incoming;
    if (previous) checkHistory(previous, incoming);
    if (!teamFolder) await requireOwner(token, {id, folder, place: 'file'});
    if (teamFolder && folder !== teamFolder) throw Error('Folder mismatch');
    const found = await collect(token, data, folder, previous, !!teamFolder);
    return {
      data,
      photos: found.photos,
      link: {
        ...{id, folder, files: found.files, version: sum, place: 'file'},
        synced: new Date().toISOString(),
        count: data.rows.length,
        schema: columns.length,
      },
    };
  },
  async publish(token, data, transient, uploaded = new Map()) {
    const {link} = data;
    if (link && !transient) await requireOwner(token, link);
    const history = data.rows ?? upgrade(data);
    const count = link?.count ?? 0;
    if (link && history.length < count) throw Error('Conflict');
    if (link && history.length === count) {
      await current(token, link.id, link.version);
      return link;
    }
    if (!link) {
      if (!(await savesAreSafe(token))) throw Error('Paused');
    } else if (photoKeys(data).some((key) => !link.files[key]))
      // Do not send photos for a save that cannot succeed.
      await current(token, link.id, link.version);
    const folder = link?.folder ?? (await createFolder(token));
    try {
      const photos: Record<string, string> = Object.create(null);
      for (const key of photoKeys(data)) {
        photos[key] =
          link?.files[key] ??
          uploaded.get(key) ??
          (await upload(token, folder, key, transient));
        if (transient?.has(key)) uploaded.set(key, photos[key]);
      }
      const body = await pack(tableRows(history, folder, photos), folder);
      const version = await digest(new Blob([body]));
      const id = link
        ? await save(token, link.id, link.version, version, body)
        : await createFile(
            token,
            {name: 'Klikeraj – shared inventory.json.gz', mimeType: packed},
            body,
            packed,
          );
      return {
        ...{id, folder, files: photos, version, place: 'file'},
        synced: new Date().toISOString(),
        count: history.length,
        schema: columns.length,
      };
    } catch (e) {
      // Nobody else knows the new folder yet.
      if (!link) await erase(token, folder).catch(() => {});
      throw e;
    }
  },
};
async function current(token: string, id: string, version: string) {
  const now = await head(token, id);
  if (now.retired) throw Error('Moved');
  if (now.paused) throw Error('Paused');
  if (now.sum !== version) throw Error('Conflict');
  return now.etag;
}
async function save(
  token: string,
  id: string,
  base: string,
  version: string,
  body: Uint8Array<ArrayBuffer>,
) {
  const etag = await current(token, id, base);
  let saved;
  try {
    saved = await replace(token, id, etag, body);
  } catch (e) {
    // The save may have arrived although its answer did not.
    if (e instanceof Error && /^4\d\d$/.test(e.message)) throw e;
    const {sum} = await head(token, id).catch(() => {
      throw e;
    });
    if (sum === base) throw e;
    if (sum !== version) throw Error('Conflict');
    return id;
  }
  if (!saved) throw Error('Conflict');
  return id;
}
