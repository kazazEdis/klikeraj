import {file, wait} from './file';
import {publish, pull, version} from './google';
import {evolve, project} from './history';
import {reconcile} from './reconcile';
import type {Link, State} from './register';
import type {Photos} from './storage';

// What Klikeraj needs from a place that keeps a shared inventory. A save based
// on an outdated version must fail with 'Conflict' and write nothing.
export interface Store {
  // How often a refused save is tried in total.
  attempts: number;
  version(token: string, id: string): Promise<string>;
  // Fails with 'Paused' when the owner's browser finds that outdated saves are
  // no longer refused. Sheets needs no such check.
  check?(token: string, link: Link): Promise<void>;
  pull(
    ...input: Parameters<typeof pull>
  ): Promise<Awaited<ReturnType<typeof pull>> & {link: Link}>;
  publish(
    token: string,
    data: State,
    transient?: Photos,
    uploaded?: Map<string, string>,
  ): Promise<Link>;
}
const sheet: Store = {attempts: 3, version, pull, publish};

export function storeOf(link: Pick<Link, 'place'>): Store {
  // A newer Klikeraj may link a place that this one cannot read or write.
  if (!link.place) return sheet;
  if (link.place !== 'file') throw Error('Layout');
  return file;
}

// Saves a coworker's change and repeats it when someone else was faster.
// Returns the newest register instead when both changed the same item, and
// nothing when the session ended meanwhile.
export async function send(
  token: string,
  current: State & {link: Link},
  next: State,
  photos: Photos,
  verify: () => Promise<unknown>,
  active: () => boolean,
): Promise<{saved: Link} | {newer: State} | undefined> {
  const {link} = current;
  const store = storeOf(link);
  await verify();
  if (!active()) return;
  const rows = evolve(current, next);
  // Keep the original baseline. Only replay on tags no other writer touched.
  const pending = {...current, ...project(rows)};
  const uploaded = new Map<string, string>();
  let candidate: State = pending;
  for (let attempt = 0; attempt < store.attempts; attempt++) {
    try {
      return {saved: await store.publish(token, candidate, photos, uploaded)};
    } catch (e) {
      if (!(e instanceof Error) || e.message !== 'Conflict') throw e;
      // Phones that were refused together should not return together.
      if (store === file)
        await wait(Math.random() * Math.min(4000, 250 * 2 ** attempt));
      await verify();
      const remote = await store.pull(token, link.id, undefined, link.folder);
      if (!active()) return;
      const edits = rows.slice(link.count);
      if (
        edits.length &&
        edits.every((edit) => remote.data.rows.some((v) => v.id === edit.id))
      )
        return {saved: remote.link};
      const result = reconcile(pending, remote);
      if (result.conflicts || attempt === store.attempts - 1)
        return {newer: {...current, ...remote.data, link: remote.link}};
      candidate = result.merged;
    }
  }
  throw Error('Conflict');
}

// A confirmed handoff that is no longer in the shared inventory.
export function missing(before: State, after: State) {
  const found = new Set(after.rows?.map((row) => row.id));
  return (before.rows ?? []).some((row) => !found.has(row.id));
}
