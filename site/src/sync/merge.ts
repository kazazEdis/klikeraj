import type {Book, Entry, Field, Stage} from '../loans/workflow';

// Two copies of a ledger combine by joining their entry versions. Nothing here
// depends on which device merges first, so every device ends with one result.
const start = (x: Entry) => x.from ?? '';
export const versionKey = (x: Entry) => x.id + '@' + start(x);

// JSON with sorted keys, so equal records always compare equal.
export function stable(value: unknown): string {
  return JSON.stringify(value, (_, x) =>
    typeof x === 'object' && x !== null && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : x,
  );
}
// An arbitrary choice that every device makes alike. The longer text wins, so
// a photo wins over its missing copy.
function pick<T>(a: T, b: T): T {
  const [x, y] = [stable(a), stable(b)];
  return x.length !== y.length ? (x.length > y.length ? a : b) : x > y ? a : b;
}
const versions = (book: Book) => [...book.entries, ...(book.history ?? [])];
const newest = (a: Entry, b: Entry) =>
  start(a) < start(b) ? 1 : start(a) > start(b) ? -1 : a.id < b.id ? -1 : 1;

// Entries, history and removed versions in one agreed order.
export function arrange(book: Book): Book {
  const dropped = [...new Set(book.dropped ?? [])].sort();
  const removed = new Set(dropped);
  const all = new Map<string, Entry>();
  for (const {until: _, ...x} of versions(book)) {
    const key = versionKey(x);
    const old = all.get(key);
    if (!removed.has(key)) all.set(key, old ? pick(old, x) : x);
  }
  const entries: Entry[] = [];
  const history: Entry[] = [];
  const next = new Map<string, string>();
  for (const x of [...all.values()].sort(newest)) {
    const until = next.get(x.id);
    if (until === undefined) entries.push(x);
    else history.push({...x, until});
    next.set(x.id, start(x));
  }
  return {
    ...book,
    entries,
    history,
    stages: book.stages ?? [],
    dropped: dropped.length ? dropped : undefined,
  };
}
const content = ({revision: _, ...book}: Book) => stable(book);
export const same = (a: Book, b: Book) => content(a) === content(b);

function rename<T extends {name: string}>(item: T, taken: T[]): T {
  const names = new Set(taken.map((x) => x.name.trim().toLowerCase()));
  let {name} = item;
  for (let i = 2; names.has(name.trim().toLowerCase()); i++)
    name = item.name.slice(0, 50) + ' (' + i + ')';
  return {...item, name};
}
// The newest design wins. Fields and steps that entries still use are kept.
function design(a: Book, b: Book, entries: Entry[], history: Entry[]) {
  const own = ({fields, stages = [], guard, salt, designed = 0}: Book) => ({
    fields,
    stages,
    guard,
    salt,
    designed,
  });
  const [x, y] = [own(a), own(b)];
  const winner =
    x.designed === y.designed ? pick(x, y) : x.designed > y.designed ? x : y;
  const other = winner === x ? y : x;
  const fields: Field[] = [...winner.fields];
  for (const f of other.fields)
    if (
      !fields.some((known) => known.id === f.id) &&
      [...entries, ...history].some((row) => row.values[f.id])
    )
      // An older entry cannot satisfy a rule that its design never had.
      fields.push({...rename(f, fields), required: false});
  const stages: Stage[] = [...winner.stages];
  for (const s of other.stages)
    if (
      !stages.some((known) => known.id === s.id) &&
      entries.some((row) => row.stage === s.id)
    )
      stages.push(rename(s, stages));
  const added = stages.slice(winner.stages.length);
  if (added.length) {
    const ids = new Set(stages.map((s) => s.id));
    added.forEach((s, i) => {
      stages[winner.stages.length + i] = {
        ...s,
        next: s.next.filter((id) => ids.has(id)),
      };
    });
    // Every step must be reachable from the first one.
    const [first] = stages;
    const missing = added.filter(
      (s) => s.id !== first.id && !first.next.includes(s.id),
    );
    stages[0] = {...first, next: [...first.next, ...missing.map((s) => s.id)]};
  }
  const extended = fields.length > winner.fields.length || added.length;
  return {
    ...winner,
    fields,
    stages,
    // The extended design is newer than both, so it wins from now on.
    designed: extended
      ? Math.max(x.designed, y.designed) + 1
      : winner.designed || undefined,
  };
}
// An entry that both sides changed. `from` is the version that did not win.
export type Clash = {id: string; from: string};
export function merge(local: Book, remote: Book) {
  const book = arrange({
    ...local,
    entries: [...local.entries, ...remote.entries],
    history: [...(local.history ?? []), ...(remote.history ?? [])],
    dropped: [...(local.dropped ?? []), ...(remote.dropped ?? [])],
  });
  const dropped = new Set(book.dropped);
  const known = [local, remote].map(
    (side) => new Set(versions(side).map(versionKey)),
  );
  const clashes: Clash[] = [];
  for (const mine of local.entries) {
    const theirs = remote.entries.find((x) => x.id === mine.id);
    if (!theirs) continue;
    const keys = [versionKey(mine), versionKey(theirs)];
    if (
      known[1].has(keys[0]) ||
      known[0].has(keys[1]) ||
      keys.some((key) => dropped.has(key))
    )
      continue;
    const older = start(mine) < start(theirs) ? mine : theirs;
    clashes.push({id: mine.id, from: start(older)});
  }
  return {
    book: {...book, ...design(local, remote, book.entries, book.history ?? [])},
    clashes,
  };
}

// Take back the latest version of one entry without touching the others.
export function withdraw(book: Book, id: string): Book {
  const current = book.entries.find((x) => x.id === id);
  const history = book.history ?? [];
  const before = history.find((x) => x.id === id);
  if (!current || !before) return book;
  const {until: _, ...restored} = before;
  return {
    ...book,
    entries: book.entries.map((x) => (x === current ? restored : x)),
    history: history.filter((x) => x !== before),
    dropped: [...(book.dropped ?? []), versionKey(current)],
  };
}
// Make an earlier version current again, as a new version.
export function choose(book: Book, clash: Clash, now = Date.now()): Book {
  const current = book.entries.find((x) => x.id === clash.id);
  const other = (book.history ?? []).find(
    (x) => x.id === clash.id && start(x) === clash.from,
  );
  if (!current || !other) return book;
  const {until: _, ...values} = other;
  const known = (book.stages ?? []).some((s) => s.id === other.stage);
  const from = new Date(
    Math.max(now, (Date.parse(start(current)) || 0) + 1),
  ).toISOString();
  return {
    ...book,
    entries: book.entries.map((x) =>
      x === current
        ? {
            ...values,
            // Its step may have been removed since.
            ...(!known && {stage: current.stage, label: current.label}),
            from,
          }
        : x,
    ),
    history: [{...current, until: from}, ...(book.history ?? [])],
  };
}
