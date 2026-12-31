import {del, get, set, update} from 'idb-keyval';
import {key as countersKey} from './model';

// Counters and ledgers save here, so that sync has one place to follow. The
// browser copy always comes first. Inventory has its own transactional store.
type Listener = (key: string) => void;
const listeners = new Set<Listener>();
// Reports saves made by this tab, after they succeed.
export function onSave(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function saved(key: string) {
  for (const listener of listeners) {
    try {
      listener(key);
    } catch (error) {
      // The record is already stored. Never report that save as failed.
      console.error(error);
    }
  }
}

// The inventory saves in its own store and reports it here. Other tabs hear of
// it too, so that an open inventory never shows an older copy.
const channel =
  typeof BroadcastChannel === 'undefined'
    ? undefined
    : new BroadcastChannel('klikeraj-saves');
channel?.addEventListener('message', ({data}) => {
  if (typeof data === 'string') saved(data);
});
export function announce(key: string) {
  saved(key);
  channel?.postMessage(key);
}

export const read = <T>(key: string) => get<T>(key);
export async function write<T>(key: string, value: T) {
  await set(key, value);
  saved(key);
}
// Reads and writes in one transaction. Throw in the callback to keep the old value.
export async function change<T>(key: string, next: (old?: T) => T) {
  await update<T>(key, next);
  saved(key);
}
export async function remove(key: string) {
  await del(key);
  saved(key);
}

// Counters stay in localStorage, where a tap is saved before the page can close.
export const readCounters = () => localStorage.getItem(countersKey);
// Returns false when another tab has saved since `previous` was read.
export function writeCounters(previous: string | null | undefined, next: string) {
  if (readCounters() !== previous) return false;
  localStorage.setItem(countersKey, next);
  saved(countersKey);
  return true;
}
