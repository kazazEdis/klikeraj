const key = 'klikeraj-ledger-order';
// Only the order is stored here. Unknown ledgers keep their place at the end.
export function sorted<T extends {key: string}>(rows: T[]) {
  let order: unknown;
  try {
    order = JSON.parse(localStorage.getItem(key) ?? '[]');
  } catch {
    // Unavailable or damaged storage falls back to the default order.
  }
  if (!Array.isArray(order)) return rows;
  const place = (row: T) => {
    const i = order.indexOf(row.key);
    return i < 0 ? order.length : i;
  };
  return [...rows].sort((a, b) => place(a) - place(b));
}
export function remember(keys: string[]) {
  localStorage.setItem(key, JSON.stringify(keys));
}
