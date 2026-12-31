import {demo, namespace} from './inventories';
import {project, evolve, upgrade, type Version} from './history';
import {createStore, get, promisifyRequest} from 'idb-keyval';
import {isObject, uid, download} from '../model';
import {empty, photoKeys, validateRegister, type State} from './register';

const store = createStore('klikeraj-equipment' + namespace, 'records');
export type Photos = Map<string, string>;

const samplePhotos = new Map<string, string>();
export async function readState() {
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
  const stored = await get<Omit<State, 'tools' | 'loans'> & {rows: Version[]}>(
    'state',
    store,
  );
  if (stored?.rows) return {...stored, ...project(stored.rows)};
  const data = validateRegister(stored ?? empty);
  const revision = stored?.revision ?? '';
  return {...data, revision, dirty: true, link: undefined, rows: upgrade(data)};
}
export function readPhoto(key: string) {
  if (demo) return Promise.resolve(samplePhotos.get(key));
  return get<string>('photo/' + key, store);
}
// Commit metadata and new photos together. Reject a stale tab inside the transaction.
export async function save(
  previous: State,
  next: State,
  photos: Photos = new Map(),
) {
  validateRegister(next);
  const rows = evolve(previous, next);
  const stored = {rows, revision: uid(), dirty: next.dirty, link: next.link};
  const updated = {...stored, ...project(rows)};
  if (demo) {
    for (const [key, value] of photos) samplePhotos.set(key, value);
    return updated;
  }
  const keep = new Set(photoKeys(updated));
  const history = await snapshots();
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
  await store('readwrite', async (db) => {
    const current = await promisifyRequest<State | undefined>(db.get('state'));
    if ((current?.revision ?? '') !== previous.revision) throw Error('Stale');
    db.put(history, 'history');
    for (const key of [
      ...photoKeys(previous),
      ...dropped.flatMap((item) => photoKeys(project(item.rows))),
    ]) {
      if (!keep.has(key)) db.delete('photo/' + key);
    }
    for (const [key, data] of photos) db.put(data, 'photo/' + key);
    db.put(stored, 'state');
    await promisifyRequest(db.transaction);
  });
  return updated;
}

export async function compress(file: File) {
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error();
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const jpeg = canvas.toDataURL('image/jpeg', 0.82);
    if (!validPhoto(jpeg)) throw Error();
    return jpeg;
  } finally {
    image.close();
  }
}
export function validPhoto(data: unknown): data is string {
  return (
    typeof data === 'string' &&
    data.length <= 6000000 &&
    /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(data)
  );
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
export async function snapshots() {
  return (await get<Snapshot[]>('history', store)) ?? [];
}
export async function recovery(index: number) {
  const item = (await snapshots())[index];
  if (!item) throw Error();
  const data = project(item.rows);
  for (const key of photoKeys(data))
    if (!validPhoto(await readPhoto(key))) throw Error();
  return data;
}
