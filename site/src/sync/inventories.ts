import {write} from '../records';
import {isObject} from '../model';
import {
  addInventory,
  dropInventory,
  inventories,
} from '../equipment/inventories';
import {
  canonical,
  combine,
  fresh,
  type Copy,
  type Shared,
} from '../equipment/branches';
import {project} from '../equipment/history';
import {addressOf} from '../equipment/access';
import type {State} from '../equipment/register';
import {
  allPhotos,
  erase,
  openState,
  readPhoto,
  save,
  validPhoto,
} from '../equipment/storage';
import {digest} from './digest';
import type {Drive, File} from './drive';
import {
  readState,
  stateKey,
  toBase64,
  toBlob,
  Unreadable,
  type SyncState,
} from './ledgers';

// What this browser last had in common with Drive.
export interface KnownInventory {
  revision: string;
  sums: string[];
  // The Google Sheet or shared file this browser uses, or nothing.
  link: string;
  // The Google Sheet the user's devices last agreed on. It stays empty with
  // `placed` above zero after the user moved the inventory to Drive.
  sheet: string;
  placed: number;
  // Photo contents never change, so each is hashed once.
  hashes: Record<string, string>;
}
interface Remote extends Copy {
  name: string;
  sheet: string;
  placed: number;
  photos: Record<string, string>;
}
const format = 'klikeraj-drive-inventory-v1';
const prefix = 'inventory-';
const text = (x: unknown): x is string => typeof x === 'string';

function parse(raw: string, id: string): Remote {
  const data: unknown = JSON.parse(raw);
  if (
    !isObject(data) ||
    data.format !== format ||
    data.id !== id ||
    !text(data.name) ||
    !text(data.sheet) ||
    !Number.isSafeInteger(data.placed) ||
    !isObject(data.photos) ||
    !Object.values(data.photos).every(text) ||
    !isObject(data.shared)
  )
    throw Error();
  const {aside, settled, era, mark} = data.shared;
  if (
    !Array.isArray(aside) ||
    !Array.isArray(settled) ||
    !settled.every(text) ||
    !Number.isSafeInteger(era) ||
    !text(mark)
  )
    throw Error();
  const shared: Shared = {
    aside: aside.map((chain) => {
      const {rows, tools} = project(chain);
      if (tools.length !== 1) throw Error();
      return rows;
    }),
    settled,
    era: Number(era),
    mark,
  };
  return {
    name: data.name,
    sheet: data.sheet,
    placed: Number(data.placed),
    photos: data.photos as Record<string, string>,
    rows: project(data.rows).rows,
    shared,
  };
}
const copyOf = (state: State): Copy => ({
  rows: state.rows ?? [],
  shared: state.shared ?? fresh,
});

// Runs after the ledgers, which record the account and the folder.
export async function syncInventories(drive: Drive) {
  const outcome = {unreadable: [] as string[], replaced: false};
  const saved = await readState();
  if (!saved) return outcome;
  const state: SyncState = saved;
  const known = (state.inventories ??= {});
  const live = (await drive.list()).filter((x) => !x.trashed);
  let folder = state.folder ?? live.find((x) => x.kind === 'folder')?.id;

  async function photosFor(
    id: string,
    next: State,
    remotes: Remote[],
    stored: Map<string, File>,
  ) {
    const photos = new Map<string, string>();
    for (const key of allPhotos(next)) {
      if (validPhoto(await readPhoto(key, id))) continue;
      const hash = remotes.map((x) => x.photos[key]).find(Boolean);
      const file = hash && stored.get(hash);
      // Evidence must not disappear quietly.
      if (!file) throw new Unreadable(key);
      const url =
        'data:image/jpeg;base64,' +
        (await toBase64(await drive.download(file)));
      if ((await digest(url)) !== hash || !validPhoto(url))
        throw new Unreadable(key);
      photos.set(key, url);
    }
    return photos;
  }

  const own = inventories();
  const ids = new Set([
    '',
    ...own.map((x) => x.id),
    ...live
      .filter((x) => x.kind === 'inventory' && x.ledger.startsWith(prefix))
      .map((x) => x.ledger.slice(prefix.length)),
  ]);
  for (const id of ids) {
    if (id && !/^[a-z0-9]+$/.test(id)) continue;
    const belonging = live
      .filter((x) => x.ledger === prefix + id)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    const files = belonging.filter((x) => x.kind === 'inventory');
    const stored = new Map(
      belonging.filter((x) => x.kind === 'photo').map((x) => [x.hash, x]),
    );
    let name = own.find((x) => x.id === id)?.name;
    let local = await openState(id);
    const link = addressOf(local.link);
    const last = known[id];
    const sums = files.map((x) => x.sum);
    const current = !!last && sums.join() === last.sums.join();
    if (
      files.length &&
      current &&
      last.revision === local.revision &&
      last.link === link &&
      // Older versions did not record the first place.
      !(link && !last.placed)
    )
      continue;
    // An untouched inventory needs no file.
    if (!files.length && !local.rows?.length && !link) continue;
    // Older records get their version IDs on the first save.
    if (!local.revision || (local.rows?.length && !(await pinned(local, id))))
      local = await save(local, local, new Map(), undefined, id);

    const remotes: Remote[] = [];
    try {
      for (const file of files) {
        const raw = await (await drive.download(file)).text();
        try {
          remotes.push(parse(raw, id));
        } catch {
          throw new Unreadable(file.id);
        }
      }
      const placement = remotes.reduce<{sheet: string; placed: number}>(
        (a, b) => (b.placed > a.placed ? b : a),
        {sheet: '', placed: 0},
      );
      let {sheet, placed} = placement;
      // Only a change made in this browser moves the inventory.
      if (
        last
          ? last.link !== link || (!!link && !placed)
          : !!link && (!remotes.length || placement.placed === 0)
      ) {
        sheet = link;
        placed++;
      }
      let theirs: Copy | undefined;
      for (const remote of remotes)
        theirs = theirs ? combine(theirs, remote) : remote;
      const mine = copyOf(local);
      let merged = theirs ?? mine;
      if (link) merged = theirs ?? {rows: [], shared: fresh};
      else if (theirs) {
        // A copy that joins now adds its items. Only copies that were already
        // in step follow a restored backup.
        if (!last || last.link)
          mine.shared = {
            ...mine.shared,
            era: theirs.shared.era,
            mark: theirs.shared.mark,
          };
        merged = combine(mine, theirs);
        if (merged === theirs) outcome.replaced = true;
      }
      if (!link && canonical(merged) !== canonical(copyOf(local))) {
        const next = {
          ...local,
          ...project(merged.rows),
          shared: merged.shared,
          dirty: true,
        };
        const photos = await photosFor(id, next, remotes, stored);
        if (id && name === undefined) addInventory(id, remotes[0].name);
        local = await save(local, next, photos, merged.shared, id);
      } else if (id && name === undefined) addInventory(id, remotes[0].name);
      name ??= remotes[0]?.name ?? '';

      const hashes: Record<string, string> = {...last?.hashes};
      for (const remote of remotes) Object.assign(hashes, remote.photos);
      const [first] = remotes;
      const settled =
        remotes.length === 1 &&
        first.sheet === sheet &&
        first.placed === placed &&
        canonical(first) === canonical(merged);
      let latest = sums;
      if (!settled) {
        folder ??= await drive.folder();
        const photos: Record<string, string> = {};
        const view = {...local, ...project(merged.rows), shared: merged.shared};
        for (const key of allPhotos(view)) {
          const image = link ? undefined : await readPhoto(key, id);
          hashes[key] ??= image ? await digest(image) : '';
          const hash = hashes[key];
          if (!hash) throw new Unreadable(key);
          photos[key] = hash;
          if (stored.has(hash) || !image) continue;
          const file = await drive.upload({
            name: 'Klikeraj photo ' + hash.slice(0, 12),
            folder,
            kind: 'photo',
            ledger: prefix + id,
            hash,
            body: toBlob(image),
          });
          stored.set(hash, {
            ...file,
            sha: '',
            hash,
            kind: 'photo',
            ledger: prefix + id,
            trashed: false,
            deleted: false,
          });
        }
        const [main, ...extra] = files;
        const {rows, shared} = merged;
        const body = {format, id, name, sheet, placed, rows, shared, photos};
        const {sum} = await drive.upload({
          old: main,
          name:
            'Klikeraj – ' +
            (name || 'Main inventory').replace(/[\\/]/g, '-') +
            '.json',
          folder,
          kind: 'inventory',
          ledger: prefix + id,
          body: new Blob([JSON.stringify(body)], {type: 'application/json'}),
        });
        for (const file of extra) await drive.trash(file.id, false);
        latest = [sum];
      }
      known[id] = {
        revision: local.revision,
        sums: latest,
        link,
        sheet,
        placed,
        hashes,
      };
      state.folder = folder;
      await write(stateKey, state);
    } catch (error) {
      // An edit was saved here meanwhile. Start again from it.
      if (error instanceof Error && error.message === 'Stale')
        throw Error('Changed');
      if (!(error instanceof Unreadable)) throw error;
      outcome.unreadable.push(name || 'Main inventory');
    }
  }
  return outcome;
}
async function pinned(state: State, id: string) {
  const again = await openState(id);
  return again.rows?.[0]?.id === state.rows?.[0]?.id;
}
// Removes inventories that Drive already has. Newer ones and Sheets stay.
export async function clearInventories(state: SyncState) {
  for (const [id, known] of Object.entries(state.inventories ?? {})) {
    const local = await openState(id);
    if (known.link || local.link || local.revision !== known.revision) continue;
    await erase(id);
    if (id) dropInventory(id);
  }
}
