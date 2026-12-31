import {uid} from '../model';

const prefix = 'klikeraj-inventory:';
const selection = 'klikeraj-current-inventory';
// Capture once per document so a different tab cannot redirect a pending write.
export const inventoryId = (() => {
  try {
    const id =
      sessionStorage.getItem(selection) ||
      localStorage.getItem(selection) ||
      '';
    return id === 'demo' ||
      (/^[a-z0-9]+$/.test(id) && localStorage.getItem(prefix + id))
      ? id
      : '';
  } catch {
    return '';
  }
})();
export const demo = inventoryId === 'demo';
export const namespace = inventoryId ? '-' + inventoryId : '';
export function inventories() {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(prefix))
      .map((key) => ({
        id: key.slice(prefix.length),
        name: localStorage.getItem(key) ?? '',
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}
// An inventory that came from the user's other device.
export function addInventory(id: string, name: string) {
  if (!/^[a-z0-9]+$/.test(id) || id === 'demo') throw Error();
  const names = new Set(inventories().map((x) => x.name.toLowerCase()));
  let free = name.trim().slice(0, 70) || id;
  for (let i = 2; names.has(free.toLowerCase()); i++)
    free = name.trim().slice(0, 64) + ' (' + i + ')';
  localStorage.setItem(prefix + id, free);
}
export const dropInventory = (id: string) =>
  localStorage.removeItem(prefix + id);
export function switchInventory(id: string, target = location.pathname + location.search) {
  sessionStorage.setItem(selection, id);
  if (id !== 'demo') localStorage.setItem(selection, id);
  location.replace(target);
}
export function newInventory(name: string, target?: string) {
  const id = uid();
  if (
    !name.trim() ||
    inventories().some(
      (x) => x.name.toLowerCase() === name.trim().toLowerCase(),
    )
  )
    throw Error();
  localStorage.setItem(prefix + id, name.trim());
  switchInventory(id, target);
}
