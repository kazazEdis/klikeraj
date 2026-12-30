import {fileId, sheetId, requireOwner} from './access';
export {sheetId} from './access';
import {get, set} from 'idb-keyval';
import {isObject, uid} from '../model';
import {photoKeys, type State, type Link} from './register';
import {project, tableRows, columns, upgrade} from './history';
import {readPhoto, validPhoto, type Photos} from './storage';

const drive = 'https://www.googleapis.com/drive/v3/files/';
const sheets = 'https://sheets.googleapis.com/v4/spreadsheets';
const scope = 'https://www.googleapis.com/auth/drive.file';
export const client: string =
  import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';
export const configured = /^\d+[\w-]*\.apps\.googleusercontent\.com$/.test(
  client,
);

let loading: Promise<void> | undefined;
export function loadGoogle() {
  if (loading) return loading;
  loading = new Promise<void>((resolve, reject) => {
    if (typeof google !== 'undefined' && google.accounts?.oauth2) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = () => resolve();
    script.onerror = () => {
      loading = undefined;
      script.remove();
      reject(Error());
    };
    document.head.append(script);
  });
  return loading;
}
export function signIn(clientId: string, resume = false) {
  return new Promise<string>((resolve, reject) => {
    google.accounts.oauth2
      .initTokenClient({
        client_id: clientId,
        scope,
        include_granted_scopes: false,
        callback: (result) =>
          result.access_token ? resolve(result.access_token) : reject(Error()),
        error_callback: reject,
      })
      .requestAccessToken({prompt: resume ? '' : 'select_account'});
  });
}
async function request(token: string, url: string, body?: object) {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: {Authorization: 'Bearer ' + token},
    body:
      body instanceof Blob
        ? body
        : body
          ? new Blob([JSON.stringify(body)], {type: 'application/json'})
          : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw Error(String(response.status));
  return response;
}
export async function version(token: string, id: string): Promise<string> {
  if (!fileId.test(id)) throw Error();
  const metadata = await (
    await request(token, drive + id + '?fields=version')
  ).json();
  if (typeof metadata.version !== 'string') throw Error();
  return metadata.version;
}
async function cacheKey(sheet: string, jpeg: string) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(jpeg),
  );
  return (
    'equipment/' + sheet + '/' + Array.from(new Uint8Array(bytes)).join('-')
  );
}
async function upload(
  token: string,
  sheet: string,
  key: string,
  transient?: Photos,
) {
  const data = transient ? transient.get(key) : await readPhoto(key);
  if (!validPhoto(data)) throw Error();
  const cache = transient ? '' : await cacheKey(sheet, data);
  const existing = transient ? undefined : await get<string>(cache);
  if (existing && fileId.test(existing)) return existing;
  const boundary = 'klikeraj' + uid();
  const jpeg = Uint8Array.from(atob(data.split(',')[1]), (x) =>
    x.charCodeAt(0),
  );
  const metadata = JSON.stringify({
    name: 'Klikeraj-' + key + '.jpg',
    mimeType: 'image/jpeg',
    parents: [sheet],
  });
  const body = new Blob(
    [
      '--' +
        boundary +
        '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
      metadata,
      '\r\n--' + boundary + '\r\nContent-Type: image/jpeg\r\n\r\n',
      jpeg,
      '\r\n--' + boundary + '--\r\n',
    ],
    {type: 'multipart/related; boundary=' + boundary},
  );
  const {id} = await (
    await request(
      token,
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      body,
    )
  ).json();
  if (typeof id !== 'string' || !fileId.test(id)) throw Error();
  if (!transient) await set(cache, id);
  return id;
}
const tabs = ['Inventory'];
// Only write to the dedicated tabs of workbooks created by this app.
async function gridSizes(token: string, id: string) {
  const response = await request(
    token,
    sheets +
      '/' +
      id +
      '?fields=sheets(properties(sheetId,title,gridProperties(rowCount)))',
  );
  const metadata: unknown = await response.json();
  if (!isObject(metadata) || !Array.isArray(metadata.sheets)) throw Error();
  const properties = metadata.sheets.map((tab: unknown) =>
    isObject(tab) ? tab.properties : undefined,
  );
  return tabs.map((title, sheetId) => {
    const tab = properties.find(
      (x) => isObject(x) && x.sheetId === sheetId && x.title === title,
    );
    if (
      !isObject(tab) ||
      !isObject(tab.gridProperties) ||
      typeof tab.gridProperties.rowCount !== 'number'
    )
      throw Error();
    return tab.gridProperties.rowCount;
  });
}
export async function checkVersion(token: string, link: Link) {
  if ((await version(token, link.id)) !== link.version) throw Error('Conflict');
}
export async function publish(
  token: string,
  data: State,
  transient?: Photos,
): Promise<Link> {
  if (data.link && !transient) await requireOwner(token, data.link);
  let id = data.link?.id;
  let folder = data.link?.folder;
  if (!folder) {
    const created = await (
      await request(token, drive.slice(0, -1) + '?fields=id', {
        name: 'Klikeraj • Equipment photos',
        mimeType: 'application/vnd.google-apps.folder',
      })
    ).json();
    if (typeof created.id !== 'string' || !fileId.test(created.id))
      throw Error();
    folder = String(created.id);
  }
  if (!id) {
    const result = await (
      await request(token, sheets, {
        properties: {title: 'Klikeraj • Equipment'},
        sheets: tabs.map((title, sheetId) => ({
          properties: {sheetId, title, gridProperties: {frozenRowCount: 1}},
        })),
      })
    ).json();
    if (
      typeof result.spreadsheetId !== 'string' ||
      !fileId.test(result.spreadsheetId)
    )
      throw Error();
    id = String(result.spreadsheetId);
  }
  if (data.link) await checkVersion(token, data.link);
  const sizes = await gridSizes(token, id);
  const files: Record<string, string> = Object.create(null);
  for (const key of photoKeys(data)) {
    files[key] =
      data.link?.files[key] ?? (await upload(token, folder, key, transient));
  }
  const history = data.rows ?? upgrade(data);
  const requests = sheetUpdates(
    history,
    folder,
    files,
    sizes[0],
    data.link?.count,
  );
  if (!requests.length && data.link) return data.link;
  if (data.link) await checkVersion(token, data.link);
  await request(token, sheets + '/' + id + ':batchUpdate', {requests});
  return {
    id,
    folder,
    files,
    version: await version(token, id),
    synced: new Date().toISOString(),
    count: data.rows?.length,
  };
}

// Keep existing versions immutable except for the end of each interval.
// The first write to an older workbook also upgrades its header.
export function sheetUpdates(
  history: ReturnType<typeof upgrade>,
  folder: string,
  files: Record<string, string>,
  capacity: number,
  count = 0,
) {
  if (count > history.length) throw Error('Conflict');
  if (count === history.length && count) return [];
  const updates: object[] = [];
  const rows = tableRows(history, folder, files);
  if (rows.length > capacity)
    updates.push({
      appendDimension: {
        sheetId: 0,
        dimension: 'ROWS',
        length: rows.length - capacity,
      },
    });
  function write(rowIndex: number, columnIndex: number, values: string[][]) {
    updates.push({
      updateCells: {
        start: {sheetId: 0, rowIndex, columnIndex},
        fields: 'userEnteredValue',
        rows: values.map((row) => ({
          values: row.map((stringValue) => ({userEnteredValue: {stringValue}})),
        })),
      },
    });
  }
  if (count) {
    const changed = new Set(history.slice(count).map((row) => row.tag));
    for (let i = count - 1; i >= 0 && changed.size; i--) {
      if (changed.delete(history[i].tag))
        write(i + 1, 11, [rows[i + 1].slice(11, 13)]);
    }
    write(count + 1, 0, rows.slice(count + 1));
  } else {
    write(0, 0, rows);
    updates.push({
      autoResizeDimensions: {
        dimensions: {
          sheetId: 0,
          dimension: 'COLUMNS',
          startIndex: 0,
          endIndex: columns.length,
        },
      },
    });
  }
  return updates;
}

function table(raw: unknown, header: string[]) {
  if (
    !isObject(raw) ||
    !Array.isArray(raw.values) ||
    JSON.stringify(raw.values[0]) !== JSON.stringify(header)
  )
    throw Error();
  return raw.values.slice(1).map((row: unknown) => {
    if (
      !Array.isArray(row) ||
      row.length > header.length ||
      !row.every((cell) => typeof cell === 'string')
    )
      throw Error();
    return header.map((_, i) => String(row[i] ?? ''));
  });
}
export function parseSheet(raw: unknown) {
  if (!isObject(raw) || !Array.isArray(raw.valueRanges)) throw Error();
  const source = raw.valueRanges[0];
  const legacy =
    isObject(source) &&
    Array.isArray(source.values) &&
    source.values[0]?.length === 14;
  const values = table(source, legacy ? columns.slice(0, 14) : columns);
  const folder = values[0]?.[13];
  if (!folder || !fileId.test(folder)) throw Error();
  const rows = values.map(
    ([
      id,
      tag,
      model,
      serial,
      event,
      status,
      person,
      condition,
      note,
      url,
      from,
      until,
      current,
      bucket,
      site,
      serviced,
      due,
      cost,
      additional,
      signatureURL,
    ]) => {
      function fileKey(link: string) {
        const key = link.match(
          /^https:\/\/drive\.google\.com\/file\/d\/([\w-]{10,150})\/view$/,
        )?.[1];
        if (!key) throw Error();
        return key;
      }
      const photo = url
        ? url.match(
            /^https:\/\/drive\.google\.com\/file\/d\/([\w-]{10,150})\/view$/,
          )?.[1]
        : '';
      if (
        photo === undefined ||
        bucket !== folder ||
        current !== (until ? 'FALSE' : 'TRUE') ||
        status !== (person ? 'Out' : status === 'Hold' ? 'Hold' : 'Available')
      )
        throw Error();
      return {
        id,
        tag,
        model,
        serial,
        event,
        hold: status === 'Hold',
        site,
        serviced,
        due,
        cost,
        extra: additional ? additional.split(' ').map(fileKey) : undefined,
        signature: signatureURL ? fileKey(signatureURL) : undefined,
        person,
        condition,
        note,
        photo,
        from,
        until,
      };
    },
  );
  return {data: project(rows), folder, legacy};
}
// Automatic pulls may extend the history and close a current interval.
// Changing any previously recorded handoff requires an explicit restore.
export function checkHistory(
  previous: State,
  incoming: ReturnType<typeof parseSheet>,
) {
  const link = previous.link;
  if (!link || incoming.folder !== link.folder) throw Error('Conflict');
  const rows = previous.rows ?? [];
  const before = tableRows(rows, link.folder, link.files);
  const after = tableRows(
    incoming.data.rows,
    incoming.folder,
    Object.fromEntries(photoKeys(incoming.data).map((key) => [key, key])),
  );
  for (const [index, row] of rows.entries()) {
    const old = before[index + 1],
      next = after[index + 1];
    if (
      !next ||
      old.some(
        (cell, i) =>
          !(
            !row.until &&
            (columns[i] === 'Valid to UTC' || columns[i] === 'Current')
          ) && cell !== next[i],
      )
    )
      throw Error('Conflict');
  }
}
export async function pull(
  token: string,
  input: string,
  previous?: State,
  teamFolder?: string,
) {
  const id = sheetId(input);
  const before = await version(token, id);
  await gridSizes(token, id);
  const response = await request(
    token,
    sheets + '/' + id + '/values:batchGet?ranges=Inventory!A:T',
  );
  const incoming = parseSheet(await response.json());
  if (previous) checkHistory(previous, incoming);
  const {data, folder} = incoming;
  if (!teamFolder) await requireOwner(token, {id, folder});
  if (teamFolder && folder !== teamFolder) throw Error('Folder mismatch');
  const photos: Photos = new Map();
  const files: Record<string, string> = Object.create(null);
  for (const key of photoKeys(data)) {
    files[key] = key;
    if (teamFolder) continue;
    if (previous?.link?.files[key] === key && validPhoto(await readPhoto(key)))
      continue;
    const file = await request(token, drive + key + '?alt=media');
    const blob = await file.blob();
    if (blob.size > 4500000 || blob.type !== 'image/jpeg') throw Error();
    const image = await new Promise<unknown>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    if (!validPhoto(image)) throw Error();
    photos.set(key, image);
    await set(await cacheKey(folder, image), key);
  }
  if ((await version(token, id)) !== before) throw Error('Conflict');
  return {
    data,
    photos,
    link: {
      id,
      folder,
      files,
      version: before,
      synced: new Date().toISOString(),
      count: incoming.legacy ? undefined : data.rows.length,
    },
  };
}
