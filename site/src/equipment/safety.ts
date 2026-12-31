import {get, set} from 'idb-keyval';
import {localDay} from '../model';
import {fileId, requireOwner} from './access';
import {archive} from './storage';
import type {State} from './register';

interface Rotation {
  enabled: boolean;
  day?: string;
  ids: string[];
}
const key = (id: string) => 'equipment/rotation/' + id;
export async function rotation(id: string): Promise<Rotation> {
  return (await get<Rotation>(key(id))) ?? {enabled: false, ids: []};
}
export async function toggleRotation(id: string, enabled: boolean) {
  const config = {...(await rotation(id)), enabled};
  await set(key(id), config);
  return config;
}

// Never overwrite an archive that was shared, moved to trash or repurposed.
export async function dailyBackup(token: string, data: State) {
  const {link} = data;
  if (!link || data.dirty) return;
  const config = await rotation(link.id);
  const day = localDay();
  if (!config.enabled || config.day === day) return;
  await requireOwner(token, link);
  const headers = {Authorization: 'Bearer ' + token};
  const ids = [...config.ids];
  const oldest = ids.length >= 3 ? ids.shift() : undefined;
  if (oldest) {
    if (!fileId.test(oldest)) throw Error();
    const info = await fetch(
      'https://www.googleapis.com/drive/v3/files/' +
        oldest +
        '?fields=shared,ownedByMe,trashed,appProperties',
      {headers, cache: 'no-store', signal: AbortSignal.timeout(15000)},
    );
    if (!info.ok) throw Error();
    const file = await info.json();
    if (
      !file.ownedByMe ||
      file.shared !== false ||
      file.trashed !== false ||
      file.appProperties?.inventoryBackup !== link.id
    )
      throw Error();
  }
  const body = new Blob([await archive(data)], {type: 'application/json'});
  const init = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files' +
      (oldest ? '/' + oldest : '') +
      '?uploadType=resumable&fields=id,size,ownedByMe,shared',
    {
      method: oldest ? 'PATCH' : 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'X-Upload-Content-Type': 'application/json',
        'X-Upload-Content-Length': String(body.size),
      },
      body: JSON.stringify({
        name: 'Klikeraj-' + day + '-' + link.id.slice(-6) + '.json',
        appProperties: {inventoryBackup: link.id},
      }),
      signal: AbortSignal.timeout(20000),
    },
  );
  const location = init.headers.get('Location');
  if (
    !init.ok ||
    !location ||
    new URL(location).origin !== 'https://www.googleapis.com'
  )
    throw Error();
  const response = await fetch(location, {
    method: 'PUT',
    body,
    signal: AbortSignal.timeout(180000),
  });
  if (!response.ok) throw Error();
  const result = await response.json();
  if (
    !result.ownedByMe ||
    result.shared !== false ||
    !fileId.test(result.id) ||
    Number(result.size) !== body.size
  )
    throw Error();
  await set(key(link.id), {
    ...(await rotation(link.id)),
    day,
    ids: [...ids, result.id],
  });
}

export async function inspectEvidence(
  token: string,
  link: NonNullable<State['link']>,
) {
  await requireOwner(token, link);
  const files = [...new Set(Object.values(link.files))];
  let external = 0,
    unavailable = 0;
  for (const id of files) {
    if (!fileId.test(id)) throw Error();
    const res = await fetch(
      'https://www.googleapis.com/drive/v3/files/' +
        id +
        '?fields=ownedByMe,trashed,parents',
      {
        headers: {Authorization: 'Bearer ' + token},
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      },
    );
    if (res.status === 404 || res.status === 403) {
      unavailable++;
      continue;
    }
    if (!res.ok) throw Error();
    const file = await res.json();
    if (file.trashed || !file.parents?.includes(link.folder)) unavailable++;
    else if (!file.ownedByMe) external++;
  }
  return {external, unavailable, total: files.length};
}
