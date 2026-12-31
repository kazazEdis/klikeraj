export const templates = {
  'Inventory & logistics': ['Received', 'Stored', 'Issued', 'Returned'],
  'Lending & borrowing': [
    'Requested',
    'Approved',
    'Transferred',
    'Received',
    'Returned',
  ],
  Money: ['Requested', 'Approved', 'Paid', 'Confirmed', 'Settled'],
  'Shared resources': ['Reserved', 'In use', 'Released'],
  Carpool: ['Scheduled', 'In progress', 'Completed', 'Settled'],
  'Shared expenses': ['Paid', 'Settled'],
  'Work hours': ['Logged', 'Approved', 'Paid'],
  Maintenance: ['Reported', 'In progress', 'Completed'],
  'Vehicle log': [],
  // A blank start. Ledgers from before templates existed also use this name.
  Custom: [],
};
export type Template = keyof typeof templates;
export const types = [
  'Text',
  'Number',
  'Currency',
  'Person',
  'Location',
  'Photo',
  'Date',
  'Time',
  'Choice',
  'Notes',
] as const;
export type Kind = (typeof types)[number];
export type Field = {
  id: string;
  name: string;
  kind: Kind;
  required: boolean;
  options: string;
};
export type Stage = {
  id: string;
  name: string;
  next: string[];
  note: boolean;
  photo: boolean;
  restricted: boolean;
  confirm: boolean;
};
export type Entry = {
  id: string;
  values: Record<string, string>;
  stage?: string;
  from?: string;
  until?: string;
  note?: string;
  photo?: string;
  confirmed?: boolean;
  archived?: boolean;
  label?: string;
};
export type Book = {
  revision: number;
  fields: Field[];
  entries: Entry[];
  history?: Entry[];
  stages?: Stage[];
  guard?: string;
  // Restored ledgers get a new ID but keep the salt of their password.
  salt?: string;
  // When the fields, steps or password were last saved. Sync keeps the newest.
  designed?: number;
  // Versions taken back with Undo, so another device cannot bring them back.
  dropped?: string[];
};
export function field(name = '', kind: Kind = 'Text', required = false): Field {
  return {id: crypto.randomUUID(), name, kind, required, options: ''};
}
export function stage(name = ''): Stage {
  return {
    name,
    id: crypto.randomUUID(),
    next: [],
    note: false,
    photo: false,
    restricted: false,
    confirm: false,
  };
}
type Column = [name: string, kind?: Kind, required?: boolean];
const date: Column = ['Date', 'Date', true];
const item: Column[] = [
  date,
  ['Description', 'Text', true],
  ['Location', 'Location'],
  ['Holder', 'Person'],
];
export const layouts: Record<Template, Column[]> = {
  'Inventory & logistics': item,
  'Lending & borrowing': [
    date,
    ['Borrower', 'Person', true],
    ['Lender', 'Person', true],
    ['Description', 'Text', true],
  ],
  Money: [
    date,
    ['Borrower', 'Person', true],
    ['Lender', 'Person', true],
    ['Amount (€)', 'Currency', true],
  ],
  'Shared resources': item,
  Carpool: [
    date,
    ['Driver', 'Person', true],
    ['Route', 'Location'],
    ['Passengers'],
    ['Distance (km)', 'Number'],
    ['Cost (€)', 'Currency'],
  ],
  'Shared expenses': [
    date,
    ['Description', 'Text', true],
    ['Paid by', 'Person', true],
    ['Amount (€)', 'Currency', true],
    ['Shared with'],
    ['Receipt', 'Photo'],
  ],
  'Work hours': [
    date,
    ['Person', 'Person', true],
    ['Hours', 'Number', true],
    ['Description'],
    ['Amount (€)', 'Currency'],
  ],
  Maintenance: [
    date,
    ['Item or place', 'Text', true],
    ['Problem or task', 'Notes', true],
    ['Assigned to', 'Person'],
    ['Cost (€)', 'Currency'],
    ['Photo', 'Photo'],
  ],
  'Vehicle log': [
    date,
    ['Vehicle', 'Text', true],
    ['Odometer (km)', 'Number', true],
    ['Fuel (l)', 'Number'],
    ['Cost (€)', 'Currency'],
    ['Notes', 'Notes'],
  ],
  Custom: [['']],
};
export function preset(type: Template, t: (s: string) => string) {
  const stages = templates[type].map((s) => stage(t(s)));
  stages.forEach((s, i) => {
    if (stages[i + 1]) s.next = [stages[i + 1].id];
  });
  if (type === 'Inventory & logistics') stages[3].next = [stages[1].id];
  const fields = layouts[type].map(([name, kind, required]) =>
    field(t(name), kind, required),
  );
  return {fields, stages};
}
// A plain sequence follows its new order. Custom branches keep their links.
export function relink(before: Stage[], after: Stage[]) {
  const following = (list: Stage[], i: number) =>
    list.slice(i + 1, i + 2).map((s) => s.id);
  return before.every((s, i) => s.next.join() === following(before, i).join())
    ? after.map((s, i) => ({...s, next: following(after, i)}))
    : after;
}
export function destinations(stages: Stage[], row: Entry) {
  const current = stages.find((s) => s.id === row.stage);
  return current
    ? stages.filter((s) => s === current || current.next.includes(s.id))
    : stages.slice(0, 1);
}
export function validStages(stages: Stage[], entries: Entry[]) {
  const names = stages.map((s) => s.name.trim().toLowerCase());
  const ids = new Set(stages.map((s) => s.id));
  if (
    names.includes('') ||
    new Set(names).size !== names.length ||
    entries.some((e) => e.stage && !ids.has(e.stage))
  )
    return false;
  const seen = new Set(stages.slice(0, 1).map((s) => s.id));
  for (const id of seen)
    stages.find((s) => s.id === id)?.next.forEach((x) => seen.add(x));
  return (
    seen.size === stages.length &&
    stages.every((s) => s.next.every((x) => ids.has(x)))
  );
}
export function revise(
  book: Book,
  row: Entry,
  authorized = false,
  now = Date.now(),
): Book {
  const old = book.entries.find((x) => x.id === row.id);
  const stages = book.stages ?? [];
  const target = destinations(stages, old ?? {id: row.id, values: {}}).find(
    (s) => s.id === row.stage,
  );
  if (stages.length && !target) throw Error('Invalid transition');
  if ((target?.restricted || (row.archived && book.guard)) && !authorized)
    throw Error('Approval required');
  if (
    !row.archived &&
    ((target?.note && !row.note?.trim()) ||
      (target?.photo && !row.photo) ||
      (target?.confirm && !row.confirmed))
  )
    throw Error('Missing evidence');
  const from = new Date(
    Math.max(now, old?.from ? Date.parse(old.from) + 1 : 0),
  ).toISOString();
  const history = book.history ?? [];
  return {
    ...book,
    history: old ? [{...old, until: from}, ...history] : history,
    entries: [
      {...row, label: target?.name, from},
      ...book.entries.filter((x) => x.id !== row.id),
    ],
  };
}
export async function passcode(password: string, salt: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bytes = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(salt),
      hash: 'SHA-256',
      iterations: 600000,
    },
    key,
    256,
  );
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}
