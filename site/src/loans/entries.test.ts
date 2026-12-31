import {beforeEach, expect, test} from 'vitest';
import {chronological, formatDay, suggestions, summarize} from './entries';
import {remember, sorted} from './order';
import {
  preset,
  relink,
  revise,
  validStages,
  type Book,
  type Template,
} from './workflow';

function make(type: Template, rows: Record<string, string>[]) {
  let book: Book = {revision: 1, entries: [], ...preset(type, (x) => x)};
  rows.forEach((row, i) => {
    const values = Object.fromEntries(
      Object.entries(row).map(([name, value]) => [
        book.fields.find((f) => f.name === name)!.id,
        value,
      ]),
    );
    const entry = {id: 'r' + i, values, stage: book.stages?.[0]?.id};
    book = revise(book, entry, false, i * 10);
  });
  return book;
}
test('a row names the entry, its amount and the remaining facts', () => {
  const book = make('Shared expenses', [
    {
      Date: '2024-12-30',
      Description: 'Power',
      'Paid by': 'Ana',
      'Amount (€)': '1050.5',
    },
  ]);
  expect(summarize(book, book.entries[0], 'en')).toEqual({
    title: 'Power',
    amount: '1,050.50 €',
    meta: 'Paid · Dec 30, 2024 · Ana',
  });
  const debt = make('Money', [{Borrower: 'Ana', Lender: 'Ivo'}]);
  expect(summarize(debt, debt.entries[0], 'en').title).toBe('Ana · Ivo');
  const only = {...debt, entries: [{id: 'x', values: {}}]};
  expect(summarize(only, only.entries[0], 'en').title).toBe('—');
});
test('the current year is left out of a row', () => {
  const year = new Date().getFullYear();
  expect(formatDay(year + '-03-05', 'en')).toBe('Mar 5');
  expect(formatDay(year - 1 + '-03-05', 'en')).toBe('Mar 5, ' + (year - 1));
});
test('moving an entry one step keeps its place in the list', () => {
  const day = {Date: '2026-12-30', 'Paid by': 'Ana'};
  const book = make('Shared expenses', [
    {...day, Description: 'First'},
    {...day, Description: 'Second'},
    {...day, Date: '2026-12-31', Description: 'Newest day'},
  ]);
  const ids = () => chronological(book).map((x) => x.id);
  expect(ids()).toEqual(['r2', 'r1', 'r0']);
  const old = book.entries.find((x) => x.id === 'r0')!;
  const moved = revise(book, {...old, stage: book.stages![1].id});
  expect(moved.entries[0].id).toBe('r0');
  expect(chronological(moved).map((x) => x.id)).toEqual(ids());
});
test('suggests known people across fields without duplicates', () => {
  const book = make('Money', [
    {Borrower: 'Ana', Lender: 'Ivo'},
    {Borrower: 'ivo', Lender: 'Mia'},
  ]);
  const lender = book.fields.find((f) => f.name === 'Lender')!;
  expect(suggestions(book, lender)).toEqual(['ivo', 'Mia', 'Ana']);
  const date = book.fields.find((f) => f.kind === 'Date')!;
  expect(suggestions(book, date)).toEqual([]);
});

test('reordered steps stay connected and keep custom branches', () => {
  const {stages} = preset('Shared resources', (x) => x);
  const turned = relink(stages, [...stages].reverse());
  expect(validStages(turned, [])).toBe(true);
  expect(turned.at(-1)!.next).toEqual([]);
  const loop = stages.map((s) => ({...s, next: [stages[0].id]}));
  expect(relink(loop, [...loop].reverse())).toEqual([...loop].reverse());
});

beforeEach(() => localStorage.clear());
test('ledger order survives new, deleted and damaged entries', () => {
  const rows = ['a', 'b', 'c'].map((key) => ({key}));
  remember(['c', 'gone', 'a']);
  expect(sorted(rows).map((x) => x.key)).toEqual(['c', 'a', 'b']);
  localStorage.setItem('klikeraj-ledger-order', '{');
  expect(sorted(rows)).toEqual(rows);
});
