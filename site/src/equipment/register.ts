import Papa from 'papaparse';
import {isObject, oneOf} from '../model';

export const conditions = ['Good', 'Worn', 'Damaged'] as const;
export type Condition = (typeof conditions)[number];
export const reasons = [
  'Under repair',
  'Missing',
  'Stolen',
  'Retired',
  'Damaged',
] as const;
export const assetFields = [
  'manufacturer',
  'subcategory',
  'supplier',
  'price',
  'purchased',
  'warranty',
  'life',
  'kit',
  'accessories',
  'reserved',
  'start',
  'end',
  'quantity',
  'minimum',
  'serviceNote',
  'modelId',
  'categoryId',
  'locationId',
  'personId',
] as const;
export type Asset = Partial<Record<(typeof assetFields)[number], string>>;
export function assetText(value?: Asset) {
  if (!value) return '';
  const fields = assetFields
    .filter((key) => value[key])
    .map((key) => [key, value[key]]);
  return fields.length ? JSON.stringify(Object.fromEntries(fields)) : '';
}
export interface Tool {
  category?: string;
  cover?: string;
  asset?: Asset;
  reason?: (typeof reasons)[number];
  tag: string;
  model: string;
  serial: string;
  hold: boolean;
  site?: string;
  serviced?: string;
  due?: string;
  cost?: string;
}
export interface Inspection {
  expected?: string;
  actor?: string;
  time: string;
  condition: Condition;
  note: string;
  photo: string;
  extra?: string[];
  signature?: string;
}
export interface Loan {
  tag: string;
  worker: string;
  out: Inspection;
  back?: Inspection;
}
export interface Register {
  tools: Tool[];
  loans: Loan[];
}
export interface Link {
  folder: string;
  files: Record<string, string>;
  id: string;
  version: string;
  synced: string;
  count?: number;
  schema?: number;
  // Where the inventory is kept. Empty for a Google Sheet.
  place?: string;
}
export interface State extends Register {
  rows?: import('./history').Version[];
  revision: string;
  link?: Link;
  // What merging with the user's other devices needs to remember.
  shared?: import('./branches').Shared;
  dirty: boolean;
}
export const empty: State = {revision: '', tools: [], loans: [], dirty: false};
export function openLoans(data: Register) {
  return new Map(data.loans.filter((x) => !x.back).map((x) => [x.tag, x]));
}
function field(
  value: unknown,
  limit: number,
  optional = false,
): value is string {
  return (
    typeof value === 'string' &&
    value.length <= limit &&
    value === value.trim() &&
    (optional || !!value)
  );
}
function inspection(value: unknown): value is Inspection {
  return (
    isObject(value) &&
    typeof value.time === 'string' &&
    Number.isFinite(Date.parse(value.time)) &&
    new Date(value.time).toISOString() === value.time &&
    oneOf(conditions, value.condition) &&
    field(value.note, 500, true) &&
    validMedia(value) &&
    validDetails(value) &&
    typeof value.photo === 'string' &&
    /^[a-zA-Z0-9_-]{0,150}$/.test(value.photo)
  );
}
function validAsset(value: unknown) {
  if (value === undefined) return true;
  if (!isObject(value) || Array.isArray(value)) return false;
  for (const [key, v] of Object.entries(value)) {
    if (
      !assetFields.some((k) => k === key) ||
      !field(
        v,
        key === 'serviceNote' || key === 'accessories' ? 500 : 100,
        true,
      )
    )
      return false;
    if (!v) continue;
    if (
      ['purchased', 'warranty', 'start', 'end'].includes(key) &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(v) ||
        !Number.isFinite(Date.parse(v)) ||
        new Date(v).toISOString().slice(0, 10) !== v)
    )
      return false;
    if (['quantity', 'minimum'].includes(key) && !/^\d{1,9}$/.test(v))
      return false;
    if (key === 'price' && !/^\d{1,9}(\.\d{1,2})?$/.test(v)) return false;
    if (key === 'life' && !/^[1-9]\d?$/.test(v)) return false;
  }
  const a = value as Asset;
  return (
    (!a.reserved && !a.start && !a.end) ||
    (!!a.reserved && !!a.start && !!a.end && a.start <= a.end)
  );
}
export function validDetails(x: Record<string, unknown>) {
  return (
    validAsset(x.asset) &&
    (x.cover === undefined ||
      (typeof x.cover === 'string' && /^[\w-]{1,150}$/.test(x.cover))) &&
    (x.category === undefined || field(x.category, 100, true)) &&
    (x.reason === undefined || oneOf(reasons, x.reason)) &&
    (x.site === undefined || field(x.site, 100, true)) &&
    [x.serviced, x.due, x.expected].every(
      (day) =>
        day === undefined ||
        day === '' ||
        (typeof day === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(day) &&
          Number.isFinite(Date.parse(day)) &&
          new Date(day).toISOString().slice(0, 10) === day),
    ) &&
    (x.cost === undefined ||
      x.cost === '' ||
      (typeof x.cost === 'string' && /^\d{1,9}(\.\d{1,2})?$/.test(x.cost)))
  );
}
export function validMedia(x: Record<string, unknown>) {
  const key = (value: unknown) =>
    typeof value === 'string' && /^[a-zA-Z0-9_-]{1,150}$/.test(value);
  return (
    (x.actor === undefined || field(x.actor, 254)) &&
    (x.extra === undefined ||
      (Array.isArray(x.extra) && x.extra.length <= 5 && x.extra.every(key))) &&
    (x.signature === undefined || key(x.signature))
  );
}
function validTool(x: unknown): x is Tool {
  return (
    isObject(x) &&
    field(x.tag, 40) &&
    field(x.model, 100) &&
    field(x.serial, 100, true) &&
    validDetails(x) &&
    (!x.reason || x.hold === true) &&
    typeof x.hold === 'boolean'
  );
}
function validLoan(x: unknown): x is Loan {
  return (
    isObject(x) &&
    field(x.tag, 40) &&
    field(x.worker, 100) &&
    inspection(x.out) &&
    (x.back === undefined || (inspection(x.back) && x.back.time >= x.out.time))
  );
}
export function validateRegister(data: unknown): Register {
  if (
    !isObject(data) ||
    !Array.isArray(data.tools) ||
    !data.tools.every(validTool) ||
    !Array.isArray(data.loans) ||
    !data.loans.every(validLoan)
  )
    throw Error('Invalid equipment data');
  const {tools, loans} = data;
  const tags = new Set(tools.map((x) => x.tag));
  if (new Set(tools.map((x) => x.tag.toUpperCase())).size !== tools.length)
    throw Error('Duplicate tag');
  const previous = new Map<string, string>();
  for (const loan of loans) {
    if (!tags.has(loan.tag) || (previous.get(loan.tag) ?? '') > loan.out.time)
      throw Error('Overlapping or unknown loan');
    previous.set(loan.tag, loan.back?.time ?? 'open');
  }
  return {tools, loans};
}
export function handoff(
  data: Register,
  tool: Tool,
  worker: string,
  check: Inspection,
  returning: boolean,
): Register {
  const loan = openLoans(data).get(tool.tag);
  if (
    (check.condition === 'Damaged' && !check.photo) ||
    Boolean(loan) !== returning ||
    (!returning &&
      (tool.asset?.quantity !== undefined ||
        tool.hold ||
        check.condition === 'Damaged'))
  )
    throw Error('Unavailable');
  const loans = loan
    ? data.loans.map((l) => (l === loan ? {...l, back: check} : l))
    : [...data.loans, {tag: tool.tag, worker: worker.trim(), out: check}];
  const tools =
    check.condition === 'Damaged'
      ? data.tools.map((t) =>
          t.tag === tool.tag
            ? {...t, hold: true, reason: 'Damaged' as const}
            : t,
        )
      : data.tools;
  return validateRegister({loans, tools});
}
export function parseTools(text: string): Tool[] {
  const {data, errors} = Papa.parse<string[]>(text, {
    skipEmptyLines: 'greedy',
    delimitersToGuess: [',', ';', '\t'],
  });
  const [head, ...rows] = data;
  if (
    errors.length ||
    !rows.length ||
    head.length !== 3 ||
    head.map((x) => x.trim().toLowerCase()).join(',') !== 'tag,model,serial' ||
    rows.some((row) => row.length !== 3)
  )
    throw Error('Invalid CSV');
  return validateRegister({
    tools: rows.map(([tag, model, serial]) => ({
      tag: tag.trim(),
      model: model.trim(),
      serial: serial.trim(),
      hold: false,
    })),
    loans: [],
  }).tools;
}
export function photoKeys(data: Register & {rows?: {cover?: string}[]}) {
  return [
    ...new Set(
      [...data.tools, ...(data.rows ?? [])]
        .flatMap((x) => (x.cover ? [x.cover] : []))
        .concat(
          data.loans
            .flatMap((x) =>
              [x.out, x.back].flatMap((c) =>
                c ? [c.photo, ...(c.extra ?? []), c.signature ?? ''] : [],
              ),
            )
            .filter(Boolean),
        ),
    ),
  ];
}
export const toolHead = [
  'Tag',
  'Model',
  'Serial',
  'On hold',
  'Status',
  'Issued to',
  'Out since',
  'Site',
  'Last service',
  'Next inspection',
  'Cost EUR',
  'Hold reason',
  'Expected return',
];
export const loanHead = [
  'Tag',
  'Worker',
  'Out (UTC)',
  'Condition out',
  'Note out',
  'Photo out',
  'Return (UTC)',
  'Condition in',
  'Note in',
  'Photo in',
  'Extra photos out',
  'Signature out',
  'Extra photos in',
  'Signature in',
  'Expected return',
  'Issued by',
  'Returned by',
];
export function rowsFor(data: Register, photo: (key: string) => string) {
  const open = openLoans(data);
  const columns = (x?: Inspection) =>
    x
      ? [x.time, x.condition, x.note, x.photo ? photo(x.photo) : '']
      : ['', '', '', ''];
  return [
    [
      toolHead,
      ...data.tools.map((t) => {
        const loan = open.get(t.tag);
        return [
          t.tag,
          t.model,
          t.serial,
          t.hold ? 'yes' : 'no',
          loan ? 'Out' : t.hold ? 'On hold' : 'Available',
          loan?.worker ?? '',
          loan?.out.time ?? '',
          t.site,
          t.serviced,
          t.due,
          t.cost,
          t.reason,
          loan?.out.expected,
        ];
      }),
    ],
    [
      loanHead,
      ...data.loans.map((l) => [
        l.tag,
        l.worker,
        ...columns(l.out),
        ...columns(l.back),
        l.out.extra?.map(photo).join(' '),
        l.out.signature ? photo(l.out.signature) : '',
        l.back?.extra?.map(photo).join(' '),
        l.back?.signature ? photo(l.back.signature) : '',
        l.out.expected,
        l.out.actor,
        l.back?.actor,
      ]),
    ],
  ];
}
