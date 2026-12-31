import type {Version} from './history';
import {uid} from '../model';
import {stable} from '../sync/merge';

// Two copies of an inventory combine item by item. Each item is one chain of
// versions, and a chain only grows. When both copies extended the same chain,
// one is shown, the other is set aside, and the user is asked. Every device
// reaches the same result, whichever merges first.
export interface Shared {
  // Complete chains that are not shown.
  aside: Version[][];
  // The last versions of chains that the user decided against.
  settled: string[];
  // A restored backup starts a new era, or the merge would undo the restore.
  era: number;
  mark: string;
}
export interface Copy {
  rows: Version[];
  shared: Shared;
}
export const fresh: Shared = {aside: [], settled: [], era: 0, mark: ''};
export const restored = (old = fresh): Shared => ({
  ...fresh,
  era: old.era + 1,
  mark: uid(),
});
const head = (chain: Version[]) => chain[chain.length - 1];
const itemOf = (row: {tag: string}) => row.tag.toUpperCase();

function chains(copy: Copy) {
  const main = new Map<string, Version[]>();
  for (const row of copy.rows) {
    const chain = main.get(row.tag);
    if (chain) chain.push(row);
    else main.set(row.tag, [row]);
  }
  return [...main.values(), ...copy.shared.aside];
}
// The same version can name a photo differently after a trip through Sheets.
function pick(a: Version, b: Version) {
  const [x, y] = [stable(a), stable(b)];
  return x.length !== y.length ? (x.length > y.length ? a : b) : x > y ? a : b;
}
function newest(a: Version[], b: Version[]) {
  const [x, y] = [head(a), head(b)];
  if (x.from !== y.from) return x.from < y.from ? 1 : -1;
  return a.length !== b.length ? b.length - a.length : x.id < y.id ? -1 : 1;
}
export function canonical({rows, shared}: Copy) {
  return stable({
    ...shared,
    rows: [...rows].sort((a, b) => (a.id < b.id ? -1 : 1)),
    aside: [...shared.aside].sort((a, b) => (head(a).id < head(b).id ? -1 : 1)),
    settled: [...shared.settled].sort(),
  });
}
export function combine(local: Copy, remote: Copy): Copy {
  const [a, b] = [local.shared, remote.shared];
  if (a.era !== b.era || a.mark !== b.mark)
    return a.era > b.era || (a.era === b.era && a.mark > b.mark)
      ? local
      : remote;
  const settled = new Set([...a.settled, ...b.settled]);
  const all = [...chains(local), ...chains(remote)];
  const versions = new Map<string, Version>();
  for (const {until: _, ...row} of all.flat()) {
    const plain = {...row, until: ''};
    const old = versions.get(row.id);
    versions.set(row.id, old ? pick(old, plain) : plain);
  }
  const items = new Map<string, Version[][]>();
  for (const chain of all) {
    const key = itemOf(chain[0]);
    items.set(key, [...(items.get(key) ?? []), chain]);
  }
  const shown: Version[][] = [];
  const aside: Version[][] = [];
  for (const group of items.values()) {
    const ends = new Map(group.map((chain) => [head(chain).id, chain]));
    // A chain that another one continues is not a conflict.
    let open = [...ends].filter(
      ([id]) =>
        !group.some(
          (other) => head(other).id !== id && other.some((v) => v.id === id),
        ),
    );
    const undecided = open.filter(([id]) => !settled.has(id));
    if (undecided.length) open = undecided;
    const [first, ...rest] = open
      .map(([, chain]) =>
        chain.map((row, i) => ({
          ...versions.get(row.id)!,
          until: chain[i + 1]?.from ?? '',
        })),
      )
      .sort(newest);
    shown.push(first);
    if (undecided.length) aside.push(...rest);
  }
  // Items keep the order they have on this device.
  const wanted = new Map(shown.flat().map((row) => [row.id, row]));
  const rows: Version[] = [];
  for (const {id} of local.rows) {
    const row = wanted.get(id);
    if (row) rows.push(row);
    wanted.delete(id);
  }
  const added = [...wanted.values()];
  added.sort((x, y) => (x.from < y.from ? -1 : x.from > y.from ? 1 : 0));
  return {
    rows: [...rows, ...added],
    shared: {...a, aside, settled: [...settled]},
  };
}
// Ends one question. `last` is the final version of the chain to give up.
export function decide(copy: Copy, last: string): Copy {
  return combine(
    {
      ...copy,
      shared: {...copy.shared, settled: [...copy.shared.settled, last]},
    },
    copy,
  );
}
// Pairs of what is shown and what was set aside.
export function conflicts({rows, shared}: Copy) {
  return shared.aside.flatMap((chain) => {
    const other = head(chain);
    const current = rows.find((v) => !v.until && itemOf(v) === itemOf(other));
    return current ? [{current, other}] : [];
  });
}
