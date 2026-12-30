import {get, set} from 'idb-keyval';
const key = 'klikeraj-people';
export async function people() {
  return (await get<string[]>(key)) ?? [];
}
export function savePeople(names: string[]) {
  return set(key, names);
}
