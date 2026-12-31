import {listAccess, type Resources} from './access';
import {erase} from './file';
import {reconcile} from './reconcile';
import type {Link, State} from './register';
import {storeOf} from './shared';

type Linked = State & {link: Link};
// Until it passed its test with two real accounts, only an address with
// ?sharedfile offers to share an inventory through a file in Drive.
export const fileOffered = new URLSearchParams(location.search).has(
  'sharedfile',
);

// Coworkers who can still save in the old place would do so unnoticed.
async function alone(token: string, link: Resources) {
  const {members, broad} = await listAccess(token, link);
  if (broad || members.length) throw Error('Still shared');
}
async function leaving(token: string, data: State) {
  const {link} = data;
  if (!link) return async () => {};
  const check = async () => {
    if ((await storeOf(link).version(token, link.id)) !== link.version)
      throw Error('Conflict');
  };
  await alone(token, link);
  await check();
  return check;
}
// Copies the inventory to a new place. The old one stays as it is. The result
// still has to be saved in this browser.
export async function move(
  token: string,
  data: State,
  place?: 'file',
): Promise<State> {
  const unchanged = await leaving(token, data);
  const link = await storeOf({place}).publish(token, {
    ...data,
    link: undefined,
  });
  try {
    await unchanged();
  } catch (e) {
    // Nobody knows the new file yet. A new sheet is left for its owner.
    if (place)
      for (const id of [link.id, link.folder])
        await erase(token, id).catch(() => {});
    throw e;
  }
  return {...data, link, dirty: false};
}
// Back to the owner's personal sync, which merges and needs no shared place.
export async function stopSharing(token: string, data: State): Promise<State> {
  await leaving(token, data);
  return {...data, link: undefined, dirty: true};
}
export async function openFile(token: string, id: string) {
  return storeOf({place: 'file'}).pull(token, id);
}

// Brings the owner's pending changes onto the newest shared inventory.
// Returns nothing when both changed the same item.
export async function catchUp(token: string, data: Linked) {
  const remote = await storeOf(data.link).pull(token, data.link.id);
  const edits = (data.rows ?? []).slice(data.link.count);
  const found = new Set(remote.data.rows.map((row) => row.id));
  // An earlier save arrived although its answer did not.
  if (edits.length && edits.every((row) => found.has(row.id)))
    return {
      state: {...data, ...remote.data, link: remote.link, dirty: false},
      photos: remote.photos,
    };
  const {merged} = reconcile(data, remote);
  return merged && {state: merged, photos: remote.photos};
}
