import {change, read, remove, write} from '../records';
import {isObject} from '../model';
import {bookKey, pack, unpack} from '../loans/backup';
import {
  catalogKey,
  deleteLedger,
  listLedgers,
  type Ledger,
} from '../loans/ledger';
import type {Book, Entry} from '../loans/workflow';
import type {Drive, File} from './drive';
import type {KnownInventory} from './inventories';
import {arrange, merge, same, type Clash} from './merge';

export const stateKey = 'klikeraj-drive-sync-v1';
interface Known {
  revision: number;
  named: number;
  sums: string[];
}
export interface SyncState {
  account: string;
  synced?: string;
  folder?: string;
  // What this browser last had in common with Drive, by ledger ID.
  ledgers: Record<string, Known>;
  clashes: Record<string, Clash[]>;
  inventories?: Record<string, KnownInventory>;
}
export const readState = () => read<SyncState>(stateKey);

const format = 'klikeraj-drive-ledger-v1';
const placeholder = /^drive-photo:([a-f0-9]{64})$/;
export async function digest(text: string) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(bytes), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('');
}
export function toBlob(url: string) {
  const [head, data] = url.split(',');
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return new Blob([bytes], {type: head.slice(5, head.indexOf(';'))});
}
export async function toBase64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}
// Replace every photo of every version. Other values pass through.
async function mapPhotos(
  book: Book,
  convert: (value: string) => Promise<string>,
): Promise<Book> {
  const ids = new Set(
    book.fields.filter((f) => f.kind === 'Photo').map((f) => f.id),
  );
  const convertEntry = async (row: Entry): Promise<Entry> => {
    const values = {...row.values};
    for (const id of ids)
      if (values[id]) values[id] = await convert(values[id]);
    return {
      ...row,
      values,
      ...(row.photo && {photo: await convert(row.photo)}),
    };
  };
  const all = async (rows: Entry[]) => {
    const result: Entry[] = [];
    for (const row of rows) result.push(await convertEntry(row));
    return result;
  };
  return {
    ...book,
    entries: await all(book.entries),
    history: await all(book.history ?? []),
  };
}
const fileName = (ledger: Ledger) =>
  'Klikeraj – ' + ledger.name.replace(/[\\/]/g, '-') + '.json';

export class Unreadable extends Error {}
interface Remote {
  name: string;
  named: number;
  template?: Ledger['template'];
  book: Book;
}
async function fetchLedger(
  drive: Drive,
  file: File,
  photos: Map<string, File>,
  local?: Book,
): Promise<Remote> {
  const raw = await (await drive.download(file.id)).text();
  const kept = new Map<string, string>();
  if (local)
    await mapPhotos(local, async (url) => {
      kept.set(await digest(url), url);
      return url;
    });
  // Only the file's own content can make it unreadable. A failed download is
  // reported as it is, so that the next sync tries again.
  function check<T>(parse: () => T): T {
    try {
      return parse();
    } catch {
      throw new Unreadable(file.id);
    }
  }
  const data = check(() => {
    const value: unknown = JSON.parse(raw);
    if (
      !isObject(value) ||
      value.format !== format ||
      value.id !== file.ledger ||
      !Number.isSafeInteger(value.named)
    )
      throw Error();
    const plain = {...value, format: 'klikeraj-ledger-v1'};
    // Check the shape before following the photo references in it.
    unpack(
      JSON.stringify(plain, (_, x) =>
        typeof x === 'string' && placeholder.test(x) ? '' : x,
      ),
    );
    return value;
  });
  const book = await mapPhotos(data.book as Book, async (reference) => {
    const hash = placeholder.exec(reference)?.[1];
    if (!hash) return reference;
    const known = kept.get(hash);
    if (known) return known;
    const photo = photos.get(hash);
    // Someone removed the photo in Drive. Keep the rest of the entry.
    if (!photo) return '';
    const encoded = await toBase64(await drive.download(photo.id));
    for (const type of ['jpeg', 'png', 'webp']) {
      const url = 'data:image/' + type + ';base64,' + encoded;
      if ((await digest(url)) !== hash) continue;
      kept.set(hash, url);
      return url;
    }
    return '';
  });
  const {named} = data;
  return check(() => {
    const saved = unpack(
      JSON.stringify({...data, format: 'klikeraj-ledger-v1', book}),
    );
    return {...saved, named: Number(named), book: arrange(saved.book)};
  });
}

export interface Outcome {
  // Names of ledgers whose Drive file could not be read. Never overwritten.
  unreadable: string[];
  changed: boolean;
}
export async function syncLedgers(
  drive: Drive,
  account: string,
): Promise<Outcome> {
  const state: SyncState = (await readState()) ?? {
    account,
    ledgers: {},
    clashes: {},
  };
  if (state.account !== account) throw Error('Account');
  const remember = () => write(stateKey, state);
  // A first run that stops early must still know which account it used.
  await remember();
  const index = await drive.list();
  const live = index.filter((x) => !x.trashed);
  let folder = live.find((x) => x.kind === 'folder')?.id;
  const outcome: Outcome = {unreadable: [], changed: false};
  const catalog = (await listLedgers()).filter((x) => x.custom);
  const remoteIds = live
    .filter((x) => x.kind === 'ledger')
    .map((x) => x.ledger);

  async function push(ledger: Ledger, files: File[], seen: string[]) {
    const book = await read<Book>(bookKey(ledger.id));
    if (!book?.fields.length) return;
    folder ??= await drive.folder();
    const target = folder;
    const uploaded = new Set(
      live
        .filter((x) => x.kind === 'photo' && x.ledger === ledger.id)
        .map((x) => x.hash),
    );
    const body = await mapPhotos(arrange(book), async (url) => {
      const hash = await digest(url);
      if (!uploaded.has(hash)) {
        await drive.upload({
          name: 'Klikeraj photo ' + hash.slice(0, 12),
          folder: target,
          kind: 'photo',
          ledger: ledger.id,
          hash,
          body: toBlob(url),
        });
        uploaded.add(hash);
      }
      return 'drive-photo:' + hash;
    });
    const data = JSON.stringify({
      ...JSON.parse(pack(ledger, body)),
      format,
      id: ledger.id,
      named: ledger.named ?? 0,
    });
    const [main, ...extra] = files;
    // Another device may have uploaded while this one was working.
    if (main && (await drive.sum(main.id)) !== seen[0]) throw Error('Changed');
    const {sum} = await drive.upload({
      id: main?.id,
      name: fileName(ledger),
      folder: target,
      kind: 'ledger',
      ledger: ledger.id,
      body: new Blob([data], {type: 'application/json'}),
    });
    for (const file of extra) await drive.trash(file.id, false);
    state.ledgers[ledger.id] = {
      revision: book.revision,
      named: ledger.named ?? 0,
      sums: [sum],
    };
    await remember();
  }

  async function removeRemote(id: string) {
    for (const file of live.filter((x) => x.ledger === id))
      await drive.trash(file.id, file.kind === 'ledger');
    delete state.ledgers[id];
    delete state.clashes[id];
    await remember();
  }

  for (const id of new Set([...catalog.map((x) => x.id), ...remoteIds])) {
    const ledger = catalog.find((x) => x.id === id);
    const files = live
      .filter((x) => x.kind === 'ledger' && x.ledger === id)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    const known = state.ledgers[id];
    const book = ledger && (await read<Book>(bookKey(id)));
    const named = ledger?.named ?? 0;
    const untouched =
      !!known && book?.revision === known.revision && named === known.named;
    const sums = files.map((x) => x.sum);
    const current =
      !!known &&
      sums.length === known.sums.length &&
      sums.every((x, i) => x === known.sums[i]);

    if (!files.length) {
      if (!ledger) continue;
      const removed = index.some(
        (x) => x.kind === 'ledger' && x.ledger === id && x.deleted,
      );
      if (removed && untouched) {
        // Deleted on another device, with nothing newer here.
        await deleteLedger(id);
        delete state.ledgers[id];
        delete state.clashes[id];
        await remember();
        outcome.changed = true;
      } else await push(ledger, [], []);
      continue;
    }
    if (!ledger && known && current) {
      // Deleted here since the last sync.
      await removeRemote(id);
      continue;
    }
    if (ledger && untouched && current) continue;

    let latest = ledger;
    let differs = files.length > 1;
    let upToDate = false;
    let revision = 0;
    if (!current || !ledger || !book) {
      const photos = new Map(
        live
          .filter((x) => x.kind === 'photo' && x.ledger === id)
          .map((x) => [x.hash, x]),
      );
      const remotes: Remote[] = [];
      try {
        for (const file of files)
          remotes.push(await fetchLedger(drive, file, photos, book));
      } catch (error) {
        if (!(error instanceof Unreadable)) throw error;
        outcome.unreadable.push(ledger?.name ?? id);
        continue;
      }
      for (const remote of remotes) {
        let clashes: Clash[] = [];
        await change<Book>(bookKey(id), (old) => {
          // A blank ledger has no fields to keep until they are first saved.
          revision = (old?.revision ?? 0) + 1;
          if (!old?.fields.length) return {...remote.book, revision};
          const merged = merge(old, remote.book);
          clashes = merged.clashes;
          if (!same(merged.book, remote.book)) differs = true;
          if (same(merged.book, arrange(old))) {
            revision = old.revision;
            return old;
          }
          return {...merged.book, revision};
        });
        if (clashes.length)
          state.clashes[id] = [
            ...(state.clashes[id] ?? []).filter(
              (x) => !clashes.some((y) => y.id === x.id),
            ),
            ...clashes,
          ];
        await change<Ledger[]>(catalogKey, (old = []) => {
          const own = old.find((x) => x.id === id);
          latest = own ?? {
            id,
            custom: true,
            currency: '',
            template: remote.template,
            name: remote.name,
            named: remote.named || undefined,
          };
          if (!own) return [...old, latest];
          if ((own.named ?? 0) > remote.named) differs = true;
          if ((own.named ?? 0) >= remote.named) return old;
          latest = {...own, name: remote.name, named: remote.named};
          return old.map((x) => (x === own ? latest! : x));
        });
      }
      outcome.changed = true;
      upToDate = !differs;
    }
    if (!latest) continue;
    if (upToDate) {
      // The revision written above. Anything saved since still has to be sent.
      state.ledgers[id] = {
        revision,
        named: latest.named ?? 0,
        sums,
      };
      await remember();
    } else {
      await remember();
      await push(latest, files, sums);
    }
  }
  state.folder = folder;
  state.synced = new Date().toISOString();
  await remember();
  return outcome;
}
// Clears the question once the user has answered it.
export async function settle(ledger: string, entry: string) {
  await change<SyncState | undefined>(
    stateKey,
    (state) =>
      state && {
        ...state,
        clashes: {
          ...state.clashes,
          [ledger]: (state.clashes[ledger] ?? []).filter((x) => x.id !== entry),
        },
      },
  );
}
// Ends the connection without telling Drive. With `clear`, ledgers that Drive
// already has are removed here, and anything newer stays.
export async function forget(clear: boolean) {
  const state = await readState();
  await remove(stateKey);
  if (!state || !clear) return;
  for (const ledger of await listLedgers()) {
    const known = state.ledgers[ledger.id];
    const book = await read<Book>(bookKey(ledger.id));
    if (
      known &&
      book?.revision === known.revision &&
      (ledger.named ?? 0) === known.named
    )
      await deleteLedger(ledger.id);
  }
}
