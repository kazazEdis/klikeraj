import {get, set} from 'idb-keyval';
import {namespace} from './inventories';
const key = 'klikeraj-people' + namespace;
export async function people() {
  return (await get<string[]>(key)) ?? [];
}
export function savePeople(names: string[]) {
  return set(key, names);
}
