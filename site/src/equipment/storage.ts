import {demo, inventoryId} from './inventories';
import {restored, type Shared} from './branches';
import {announce} from '../records';
import {project, evolve, upgrade, type Version} from './history';
import {clear, createStore, get, promisifyRequest} from 'idb-keyval';
import {isObject, uid, download} from '../model';
import {keepStorage} from '../persist';
import {validPhoto} from '../photo';
export {compress, validPhoto} from '../photo';
import {empty, photoKeys, validateRegister, type State} from './register';

export const inventoryKey = (id: string) =>
  'klikeraj-equipment' + (id ? '-' + id : '');
type Store = ReturnType<typeof createStore>;
const stores = new Map<string, Store>();
function storeOf(id: string) {
  let found = stores.get(id);
  if (!found) {
    found = createStore(inventoryKey(id), 'records');
    stores.set(id, found);
  }
  return found;
}
export type Photos = Map<string, string>;

const samplePhotos = new Map<string, string>();
export async function readState(): Promise<State> {
  if (demo) {
    samplePhotos.clear();
    const tools = ['Camera', 'Tripod', 'Drill', 'Charger'].map((model, i) => ({
      model,
      tag: 'D0' + (i + 1),
      hold: false,
      serial: '',
      site: 'Studio',
      asset: {price: String(50 * (i + 1)), kit: i < 2 ? 'Studio' : ''},
    }));
    const loans = [
      {
        tag: 'D01',
        worker: 'Ana',
        out: {
          time: new Date(Date.now() - 3 * 86400000).toISOString(),
          condition: 'Good' as const,
          photo: '',
          note: '',
          expected: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
        },
      },
    ];
    return {...empty, ...project(upgrade({tools, loans}))};
  }
  return openState(inventoryId);
}
// The sync reads every inventory, not only the one on screen.
export async function openState(id: string): Promise<State> {
  const stored = await get<Omit<State, 'tools' | 'loans'> & {rows: Version[]}>(
    'state',
    storeOf(id),
  );
  if (stored?.rows) return {...stored, ...project(stored.rows)};
  const data = validateRegister(stored ?? empty);
  const revision = stored?.revision ?? '';
  return {...data, revision, dirty: true, link: undefined, rows: upgrade(data)};
}
export function readPhoto(key: string, id = inventoryId) {
  if (demo && id === inventoryId) return Promise.resolve(samplePhotos.get(key));
  return get<string>('photo/' + key, storeOf(id));
}
const setAside = (shared?: Shared) =>
  (shared?.aside ?? []).flatMap((chain) => photoKeys(project(chain)));
export const allPhotos = (data: State) => [
  ...new Set([...photoKeys(data), ...setAside(data.shared)]),
];
// Commit metadata and new photos together. Reject a stale tab inside the transaction.
export async function save(
  previous: State,
  next: State,
  photos: Photos = new Map(),
  merged?: Shared,
  id = inventoryId,
) {
  validateRegister(next);
  const rows = evolve(previous, next);
  const ids = new Set(rows.map((v) => v.id));
  const replaced = previous.rows?.some((v) => !ids.has(v.id));
  const stored = {
    rows,
    revision: uid(),
    dirty: next.dirty,
    link: next.link,
    shared: merged ?? (replaced ? restored(previous.shared) : previous.shared),
  };
  const updated = {...stored, ...project(rows)};
  if (demo && id === inventoryId) {
    for (const [key, value] of photos) samplePhotos.set(key, value);
    return updated;
  }
  const keep = new Set(allPhotos(updated));
  const history = await snapshots(id);
  const dropped: Snapshot[] = [];
  if (
    previous.rows?.length &&
    (next.rows !== previous.rows || previous.rows.length !== rows.length)
  ) {
    history.unshift({time: Date.now(), rows: previous.rows});
    dropped.push(...history.splice(10));
  }
  for (const item of history)
    for (const row of item.rows) {
      for (const key of [
        row.cover,
        row.photo,
        ...(row.extra ?? []),
        row.signature,
      ])
        if (key) keep.add(key);
    }
  await storeOf(id)('readwrite', async (db) => {
    const current = await promisifyRequest<State | undefined>(db.get('state'));
    if ((current?.revision ?? '') !== previous.revision) throw Error('Stale');
    db.put(history, 'history');
    for (const key of [
      ...allPhotos(previous),
      ...dropped.flatMap((item) => photoKeys(project(item.rows))),
    ]) {
      if (!keep.has(key)) db.delete('photo/' + key);
    }
    for (const [key, data] of photos) db.put(data, 'photo/' + key);
    db.put(stored, 'state');
    await promisifyRequest(db.transaction);
  });
  keepStorage();
  announce(inventoryKey(id));
  return updated;
}

export async function archive(data: State) {
  const photos: Record<string, string> = Object.create(null);
  for (const key of photoKeys(data)) {
    const image = await readPhoto(key);
    if (!validPhoto(image)) throw Error();
    photos[key] = image;
  }
  return JSON.stringify({
    format: 'equipment-v2',
    rows: data.rows ?? upgrade(data),
    photos,
  });
}
export async function backup(data: State) {
  download('equipment.json', await archive(data));
}
export function unpack(raw: unknown) {
  if (
    !isObject(raw) ||
    !['equipment-v1', 'equipment-v2'].includes(String(raw.format)) ||
    !isObject(raw.photos)
  )
    throw Error();
  const data =
    raw.format === 'equipment-v2' ? project(raw.rows) : validateRegister(raw);
  const photos: Photos = new Map();
  for (const key of photoKeys(data)) {
    const jpeg = raw.photos[key];
    if (!validPhoto(jpeg)) throw Error();
    photos.set(key, jpeg);
  }
  return {data, photos};
}

interface Snapshot {
  time: number;
  rows: Version[];
}
export async function snapshots(id = inventoryId) {
  return (await get<Snapshot[]>('history', storeOf(id))) ?? [];
}
export async function erase(id: string) {
  await clear(storeOf(id));
  announce(inventoryKey(id));
}
export async function recovery(index: number) {
  const item = (await snapshots())[index];
  if (!item) throw Error();
  const data = project(item.rows);
  for (const key of photoKeys(data))
    if (!validPhoto(await readPhoto(key))) throw Error();
  return data;
}
