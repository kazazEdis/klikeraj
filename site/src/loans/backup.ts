import {download, isObject, localDay, oneOf} from '../model';
import type {Ledger} from './ledger';
import {
  templates,
  types,
  validStages,
  type Book,
  type Entry,
  type Field,
  type Stage,
  type Template,
} from './workflow';

const format = 'klikeraj-ledger-v1';
export const bookKey = (id: string) => 'custom-ledger-' + id;

export function pack(ledger: Ledger, book: Book) {
  return JSON.stringify({
    format,
    name: ledger.name,
    template: ledger.template,
    book: {...book, salt: book.salt ?? bookKey(ledger.id)},
  });
}
export function exportLedger(ledger: Ledger, book: Book) {
  const name = ledger.name.replace(/[^\p{L}\p{N}]+/gu, '-');
  download(
    'ledger-' + name + '-' + localDay() + '.json',
    pack(ledger, book),
  );
}
const text = (value: unknown, limit = Infinity): value is string =>
  typeof value === 'string' && value.length <= limit;
const optional = (value: unknown, check: (x: unknown) => boolean) =>
  value === undefined || check(value);
const flag = (value: unknown) => typeof value === 'boolean';
const image = (value: unknown) =>
  value === '' ||
  (typeof value === 'string' &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(value));
const time = (value: unknown) =>
  typeof value === 'string' && Number.isFinite(Date.parse(value));
const unique = (rows: {id: string}[]) =>
  new Set(rows.map((x) => x.id)).size === rows.length;

function validField(x: unknown): x is Field {
  return (
    isObject(x) &&
    text(x.id, 60) &&
    !!x.id &&
    text(x.name, 70) &&
    !!x.name.trim() &&
    oneOf(types, x.kind) &&
    flag(x.required) &&
    text(x.options)
  );
}
function validStage(x: unknown): x is Stage {
  return (
    isObject(x) &&
    text(x.id, 60) &&
    !!x.id &&
    text(x.name, 60) &&
    Array.isArray(x.next) &&
    x.next.every((id) => text(id, 60)) &&
    [x.note, x.photo, x.restricted, x.confirm].every(flag)
  );
}
function validEntry(x: unknown, photos: string[]): x is Entry {
  if (!isObject(x) || !isObject(x.values)) return false;
  const {values} = x;
  return (
    text(x.id, 60) &&
    !!x.id &&
    Object.values(values).every((v) => text(v)) &&
    photos.every((id) => optional(values[id], image)) &&
    [x.stage, x.note, x.label].every((v) => optional(v, (s) => text(s))) &&
    [x.from, x.until].every((v) => optional(v, time)) &&
    [x.confirmed, x.archived].every((v) => optional(v, flag)) &&
    optional(x.photo, image)
  );
}
// Files are untrusted. Check every value the ledger later renders or computes.
export function unpack(raw: string): {
  name: string;
  template?: Template;
  book: Book;
} {
  const data: unknown = JSON.parse(raw);
  if (
    !isObject(data) ||
    data.format !== format ||
    !text(data.name, 70) ||
    !data.name.trim() ||
    !isObject(data.book)
  )
    throw Error('Invalid backup');
  const {
    fields,
    entries,
    history = [],
    stages = [],
    guard,
    salt,
    designed,
    dropped,
  } = data.book;
  if (!Array.isArray(fields) || !fields.length || !fields.every(validField))
    throw Error('Invalid fields');
  const photos = fields.filter((f) => f.kind === 'Photo').map((f) => f.id);
  const valid = (x: unknown): x is Entry => validEntry(x, photos);
  if (
    !Array.isArray(stages) ||
    !stages.every(validStage) ||
    !Array.isArray(entries) ||
    !entries.every(valid) ||
    !Array.isArray(history) ||
    !history.every(valid) ||
    ![fields, stages, entries].every(unique) ||
    !validStages(stages, entries) ||
    !optional(guard, (x) => text(x, 100)) ||
    !optional(salt, (x) => text(x, 100)) ||
    !optional(designed, (x) => Number.isSafeInteger(x)) ||
    !optional(
      dropped,
      (x) => Array.isArray(x) && x.every((key) => text(key, 100)),
    ) ||
    (!!guard && !salt)
  )
    throw Error('Invalid backup');
  return {
    name: data.name.trim(),
    template: (Object.keys(templates) as Template[]).find(
      (x) => x === data.template,
    ),
    book: {
      revision: 1,
      fields,
      entries,
      history,
      stages,
      guard: guard as string | undefined,
      salt: salt as string | undefined,
      designed: designed as number | undefined,
      dropped: dropped as string[] | undefined,
    },
  };
}
