import {publish, pull, version} from './google';
import {evolve, project} from './history';
import {reconcile} from './reconcile';
import type {Link, State} from './register';
import type {Photos} from './storage';

// What Klikeraj needs from a place that keeps a shared inventory. A save based
// on an outdated version must fail with 'Conflict' and write nothing.
export interface Store {
  version(token: string, id: string): Promise<string>;
  pull: typeof pull;
  publish(
    token: string,
    data: State,
    transient?: Photos,
    uploaded?: Map<string, string>,
  ): Promise<Link>;
}
const sheet: Store = {version, pull, publish};

export function storeOf(link: Pick<Link, 'place'>): Store {
  // A newer Klikeraj may link a place that this one cannot read or write.
  if (link.place) throw Error('Layout');
  return sheet;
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
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return {saved: await store.publish(token, candidate, photos, uploaded)};
    } catch (e) {
      if (!(e instanceof Error) || e.message !== 'Conflict') throw e;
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
      if (result.conflicts || attempt === 2)
        return {newer: {...current, ...remote.data, link: remote.link}};
      candidate = result.merged;
    }
  }
  throw Error('Conflict');
}
