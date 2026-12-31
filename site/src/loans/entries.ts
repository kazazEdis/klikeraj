import type {Book, Entry, Field} from './workflow';

// A row shows what identifies the entry. The rest opens with it.
export function summarize(
  book: Book,
  row: Entry,
  lang: string,
): {title: string; amount: string; meta: string} {
  const filled = book.fields.filter((f) => row.values[f.id]);
  const value = (f: Field) => row.values[f.id];
  const text = filled.filter((f) => !['Photo', 'Currency'].includes(f.kind));
  const label = text.find(
    (f) => f.required && ['Text', 'Notes'].includes(f.kind),
  );
  const people = text.filter((f) => f.required && f.kind === 'Person');
  const fallback = text.find((f) => f.kind !== 'Date') ?? text[0];
  const heads = label ? [label] : people.length ? people : [fallback];
  const main = heads.filter((f) => f !== undefined);
  const money = filled.find((f) => f.kind === 'Currency');
  return {
    title: main.map(value).join(' · ') || '—',
    amount: money ? formatAmount(money, Number(value(money)), lang) : '',
    meta: [
      row.label,
      ...text
        .filter((f) => !main.includes(f) && f.kind !== 'Notes')
        .map((f) =>
          f.kind === 'Date'
            ? formatDay(value(f), lang)
            : f.kind === 'Number'
              ? f.name + ' ' + value(f)
              : value(f),
        ),
    ]
      .filter(Boolean)
      .join(' · '),
  };
}
export function formatAmount(field: Field, amount: number, lang: string) {
  const text = amount.toLocaleString(lang, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  // The field name is the only record of the currency.
  return field.name.includes('€') ? text + ' €' : text;
}
export function formatDay(day: string, lang: string) {
  const date = new Date(day + 'T00:00');
  return Number.isNaN(+date)
    ? day
    : date.toLocaleDateString(lang, {
        day: 'numeric',
        month: 'short',
        // This year goes without saying and leaves room for the amount.
        year:
          date.getFullYear() === new Date().getFullYear()
            ? undefined
            : 'numeric',
      });
}
// Newest date first, then newest entry. Saving a step must not move a row.
export function chronological(book: Book) {
  const day = book.fields.find((f) => f.kind === 'Date')?.id ?? '';
  const created = new Map<string, string>();
  for (const x of [...(book.history ?? []), ...book.entries]) {
    const from = x.from ?? '';
    const known = created.get(x.id);
    if (known === undefined || from < known) created.set(x.id, from);
  }
  const compare = (a = '', b = '') => (a < b ? 1 : a > b ? -1 : 0);
  return [...book.entries].sort(
    (a, b) =>
      compare(a.values[day], b.values[day]) ||
      compare(created.get(a.id), created.get(b.id)),
  );
}
// Names repeat between fields such as borrower and lender. Other text does not.
export function suggestions(book: Book, field: Field) {
  if (!['Text', 'Person', 'Location'].includes(field.kind)) return [];
  const ids =
    field.kind === 'Person'
      ? book.fields.filter((f) => f.kind === 'Person').map((f) => f.id)
      : [field.id];
  const seen = new Map<string, string>();
  for (const row of [...book.entries, ...(book.history ?? [])])
    for (const id of ids) {
      const value = row.values[id];
      if (value && !seen.has(value.toLowerCase()))
        seen.set(value.toLowerCase(), value);
    }
  return [...seen.values()].slice(0, 30);
}
