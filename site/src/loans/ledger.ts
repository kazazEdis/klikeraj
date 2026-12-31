import type {Template} from './workflow';
import type {Book} from './workflow';
import {bookKey} from './backup';
import {del, get, set, update} from 'idb-keyval';

// Transport is user-controlled. Each event signs the complete preceding
// history and the original terms. A device key proves continuity, not identity.
const keyName = 'klikeraj-loan-key-v1';
const bookName = 'klikeraj-loans-v1';
export const currencies = [
  'EUR',
  'USD',
  'GBP',
  'CHF',
  'CAD',
  'AUD',
  'BAM',
  'RSD',
  'PLN',
  'CZK',
];
export interface Ledger {
  template?: Template;
  custom?: boolean;
  id: string;
  name: string;
  currency: string;
}
const catalogKey = 'klikeraj-ledger-list-v1';
export async function listLedgers() {
  return (await get<Ledger[]>(catalogKey)) ?? [];
}
export async function addLedger(
  name: string,
  currency: string,
  custom = false,
  template?: Template,
) {
  const ledger = {
    template,
    custom,
    name: name.trim(),
    currency,
    id: crypto.randomUUID(),
  };
  if (
    !ledger.name ||
    ledger.name.length > 70 ||
    (currency && !currencies.includes(currency))
  )
    throw Error();
  await update<Ledger[]>(catalogKey, (old = []) => {
    if (old.some((l) => l.name.toLowerCase() === ledger.name.toLowerCase()))
      throw Error();
    return [...old, ledger];
  });
  return ledger;
}
// Templates and backups always create another ledger and never replace records.
export async function createLedger(
  saved: {name: string; template?: Template; book: Book},
  reserved: string[] = [],
) {
  const ledger: Ledger = {
    template: saved.template,
    custom: true,
    name: saved.name,
    currency: '',
    id: crypto.randomUUID(),
  };
  // Write the records first. A listed ledger must never be missing its book.
  await set(bookKey(ledger.id), saved.book);
  try {
    await update<Ledger[]>(catalogKey, (old = []) => {
      const taken = new Set(
        [...reserved, ...old.map((l) => l.name)].map((x) => x.toLowerCase()),
      );
      for (let i = 2; taken.has(ledger.name.toLowerCase()); i++)
        ledger.name = saved.name.slice(0, 60) + ' (' + i + ')';
      return [...old, ledger];
    });
  } catch (error) {
    await del(bookKey(ledger.id));
    throw error;
  }
  return ledger;
}
export async function renameLedger(
  id: string,
  name: string,
  reserved: string[] = [],
) {
  const next = name.trim();
  const same = (x: string) => x.toLowerCase() === next.toLowerCase();
  if (!next || next.length > 70 || reserved.some(same)) throw Error();
  await update<Ledger[]>(catalogKey, (old = []) => {
    if (
      !old.some((l) => l.id === id) ||
      old.some((l) => l.id !== id && same(l.name))
    )
      throw Error();
    return old.map((l) => (l.id === id ? {...l, name: next} : l));
  });
}
// Remove the list entry first. If the second step fails, the leftover book is
// hidden rather than leaving a listed ledger without its records.
export async function deleteLedger(id: string) {
  await update<Ledger[]>(catalogKey, (old = []) =>
    old.filter((l) => l.id !== id),
  );
  await del(bookKey(id));
}
const algorithm = {name: 'ECDSA', namedCurve: 'P-256'};
const signing = {name: 'ECDSA', hash: 'SHA-256'};
const encode = (value: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(value)));
const bytes = (text: string) =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
export interface Device {
  key: CryptoKey;
  publicKey: string;
}
export async function device(): Promise<Device> {
  let pair = await get<CryptoKeyPair>(keyName);
  if (!pair) {
    const fresh = (await crypto.subtle.generateKey(algorithm, false, [
      'sign',
      'verify',
    ])) as CryptoKeyPair;
    await update<CryptoKeyPair>(keyName, (old) => old ?? fresh);
    pair = await get<CryptoKeyPair>(keyName);
  }
  if (!pair) throw Error();
  return {
    key: pair.privateKey,
    publicKey: encode(await crypto.subtle.exportKey('raw', pair.publicKey)),
  };
}
export function deviceCode(key: string) {
  return key.slice(2, 14).match(/.{4}/g)?.join(' ');
}
export interface Terms {
  borrower: string;
  lender: string;
  subject: string;
  cents: number;
  due: string;
}
const flow = {
  start: ['request'],
  request: ['approve', 'decline'],
  approve: ['sent'],
  sent: ['received', 'dispute'],
  received: ['returned'],
  returned: ['closed', 'dispute'],
  closed: [],
  decline: [],
  dispute: [],
} as const;
export type Step = Exclude<keyof typeof flow, 'start'>;
interface Entry {
  action: Step;
  at: string;
  by: string;
  signature: string;
}
export interface Receipt extends Terms {
  format: 'klikeraj-loan-v1';
  id: string;
  events: Entry[];
}
export function euros(input: string) {
  const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(input.trim());
  if (!match) throw Error();
  const amount =
    Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (!amount) throw Error();
  return amount;
}
export function role(r: Receipt, key: string) {
  if (r.events[0]?.by === key) return 'Borrower';
  if (r.events[1]?.by === key) return 'Lender';
  return undefined;
}
export function choices(r: Receipt, key: string): readonly Step[] {
  const last = r.events.at(-1)?.action ?? 'start';
  const actor = role(r, key);
  if (last === 'start') return flow[last];
  if (last === 'request') return actor ? [] : flow[last];
  const needed = ['approve', 'returned'].includes(last) ? 'Lender' : 'Borrower';
  return actor === needed ? flow[last] : [];
}
function message(r: Receipt, action: Step, at: string, by: string) {
  return new TextEncoder().encode(
    JSON.stringify([
      r.format,
      r.id,
      r.borrower,
      r.lender,
      r.subject,
      r.cents,
      r.due,
      r.events.map((x) => [x.action, x.at, x.by, x.signature]),
      action,
      at,
      by,
    ]),
  );
}
function validate(r: Receipt) {
  if (
    r.format !== 'klikeraj-loan-v1' ||
    typeof r.id !== 'string' ||
    !/^[-a-f0-9]{36}$/.test(r.id) ||
    !Array.isArray(r.events) ||
    r.events.length > 6
  )
    throw Error();
  for (const x of [r.borrower, r.lender, r.subject])
    if (
      typeof x !== 'string' ||
      !x.trim() ||
      x.length > 120 ||
      /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/u.test(x)
    )
      throw Error();
  if (
    !Number.isSafeInteger(r.cents) ||
    r.cents < 0 ||
    r.cents > 99999999999 ||
    (r.cents > 0 && !currencies.includes(r.subject))
  )
    throw Error();
  if (
    typeof r.due !== 'string' ||
    (r.due &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(r.due) ||
        new Date(r.due).toISOString().slice(0, 10) !== r.due))
  )
    throw Error();
}
export async function sign(r: Receipt, action: Step, d: Device) {
  validate(r);
  if (!choices(r, d.publicKey).includes(action)) throw Error();
  const at = new Date().toISOString();
  const by = d.publicKey;
  const signature = encode(
    await crypto.subtle.sign(signing, d.key, message(r, action, at, by)),
  );
  return {...r, events: [...r.events, {action, at, by, signature}]};
}
export async function verifyReceipt(raw: string): Promise<Receipt> {
  if (raw.length > 16000) throw Error();
  const input: Receipt = JSON.parse(raw);
  validate(input);
  if (!input.events.length) throw Error();
  const {format, id, borrower, lender, subject, cents, due} = input;
  const r: Receipt = {
    format,
    id,
    borrower,
    lender,
    subject,
    cents,
    due,
    events: [],
  };
  for (const {action, at, by, signature} of input.events) {
    if (
      typeof by !== 'string' ||
      typeof signature !== 'string' ||
      typeof at !== 'string' ||
      new Date(at).toISOString() !== at ||
      !choices(r, by).includes(action)
    )
      throw Error();
    const key = await crypto.subtle.importKey(
      'raw',
      bytes(by),
      algorithm,
      true,
      ['verify'],
    );
    if (
      encode(await crypto.subtle.exportKey('raw', key)) !== by ||
      !(await crypto.subtle.verify(
        signing,
        key,
        bytes(signature),
        message(r, action, at, by),
      ))
    )
      throw Error();
    r.events.push({action, at, by, signature});
  }
  return r;
}
export function extend(book: Receipt[], r: Receipt, key: string) {
  const old = book.find((x) => x.id === r.id);
  if (!role(r, key) && r.events.length !== 1) throw Error();
  if (
    old &&
    (r.events.length <= old.events.length ||
      JSON.stringify(r.events.slice(0, old.events.length)) !==
        JSON.stringify(old.events))
  )
    throw Error();
  return [r, ...book.filter((x) => x.id !== r.id)];
}
interface LocalEntry {
  ledger: string;
  record: Receipt;
}
export async function readBook(id: string) {
  return ((await get<LocalEntry[]>(bookName)) ?? [])
    .filter((row) => row.ledger === id)
    .map((row) => row.record);
}
export async function record(r: Receipt, key: string, ledger: Ledger) {
  if (ledger.currency !== (r.cents ? r.subject : '')) throw Error();
  await update<LocalEntry[]>(bookName, (book = []) => {
    const old = book.find((x) => x.record.id === r.id);
    if (old && old.ledger !== ledger.id) throw Error();
    extend(old ? [old.record] : [], r, key);
    return [
      {ledger: ledger.id, record: r},
      ...book.filter((x) => x.record.id !== r.id),
    ];
  });
  return readBook(ledger.id);
}
