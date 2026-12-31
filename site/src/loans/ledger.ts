import type {Template} from './workflow';
import type {Book} from './workflow';
import {bookKey} from './backup';
import {change, read, remove, write} from '../records';

// Transport is user-controlled. Each event signs the complete preceding
// history and the original terms. A device key proves continuity, not identity.
const keyName = 'klikeraj-loan-key-v1';
const recoveredName = 'klikeraj-loan-recovered-v1';
export const bookName = 'klikeraj-loans-v1';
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
  // When the name was last changed. Sync keeps the newest.
  named?: number;
}
export const catalogKey = 'klikeraj-ledger-list-v1';
export async function listLedgers() {
  return (await read<Ledger[]>(catalogKey)) ?? [];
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
  await change<Ledger[]>(catalogKey, (old = []) => {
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
  await write(bookKey(ledger.id), saved.book);
  try {
    await listRestored(ledger, reserved);
  } catch (error) {
    await remove(bookKey(ledger.id));
    throw error;
  }
  return ledger;
}
// Give the ledger a free name and add it to the list.
export async function listRestored(ledger: Ledger, reserved: string[]) {
  const {name} = ledger;
  await change<Ledger[]>(catalogKey, (old = []) => {
    const taken = new Set(
      [...reserved, ...old.map((l) => l.name)].map((x) => x.toLowerCase()),
    );
    for (let i = 2; taken.has(ledger.name.toLowerCase()); i++)
      ledger.name = name.slice(0, 60) + ' (' + i + ')';
    return [...old, ledger];
  });
}
export async function renameLedger(
  id: string,
  name: string,
  reserved: string[] = [],
) {
  const next = name.trim();
  const same = (x: string) => x.toLowerCase() === next.toLowerCase();
  if (!next || next.length > 70 || reserved.some(same)) throw Error();
  await change<Ledger[]>(catalogKey, (old = []) => {
    if (
      !old.some((l) => l.id === id) ||
      old.some((l) => l.id !== id && same(l.name))
    )
      throw Error();
    return old.map((l) => (l.id === id ? {...l, name: next, named: Date.now()} : l));
  });
}
// Remove the list entry first. If the second step fails, the leftover book is
// hidden rather than leaving a listed ledger without its records.
export async function deleteLedger(id: string) {
  await change<Ledger[]>(catalogKey, (old = []) =>
    old.filter((l) => l.id !== id),
  );
  await remove(bookKey(id));
}
export const algorithm = {name: 'ECDSA', namedCurve: 'P-256'};
export const signing = {name: 'ECDSA', hash: 'SHA-256'};
export const encode = (value: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(value)));
export const bytes = (text: string) =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
// A chain of keys. Each one signed the next, starting with a key that already
// took part in a loan. It lets a restored browser act for the lost one.
export interface Handover {
  from: string;
  links: {to: string; signature: string}[];
}
export const maxLinks = 8;
export interface Device {
  // Missing when a backup was restored to read only.
  key?: CryptoKey;
  publicKey: string;
  via?: Handover;
}
// The key that a person's loans know them by.
export const identity = (d: Device) => d.via?.from ?? d.publicKey;
export async function device(): Promise<Device> {
  let pair = await read<CryptoKeyPair>(keyName);
  if (!pair) {
    const fresh = (await crypto.subtle.generateKey(algorithm, false, [
      'sign',
      'verify',
    ])) as CryptoKeyPair;
    await change<CryptoKeyPair>(keyName, (old) => old ?? fresh);
    pair = await read<CryptoKeyPair>(keyName);
  }
  if (!pair) throw Error();
  return {
    key: pair.privateKey,
    publicKey: encode(await crypto.subtle.exportKey('raw', pair.publicKey)),
  };
}
export async function recovered() {
  return (await read<Device[]>(recoveredName)) ?? [];
}
export async function identities(): Promise<Device[]> {
  return [await device(), ...(await recovered())];
}
// Keep a working key over a restored one, and any key over none.
export async function addRecovered(devices: Device[]) {
  const own = (await device()).publicKey;
  await change<Device[]>(recoveredName, (old = []) => {
    const kept = new Map(old.map((d) => [identity(d), d]));
    for (const d of devices) {
      const id = identity(d);
      if (id !== own && !kept.get(id)?.key) kept.set(id, d);
    }
    return [...kept.values()];
  });
}
export const publicKeyOf = (raw: string) =>
  crypto.subtle.importKey('raw', bytes(raw), algorithm, true, ['verify']);
const handoverMessage = (from: string, to: string) =>
  new TextEncoder().encode(
    JSON.stringify(['klikeraj-loan-handover-v1', from, to]),
  );
export async function handOver(d: Device, to: string): Promise<Handover> {
  const links = d.via?.links ?? [];
  if (!d.key || links.length >= maxLinks) throw Error();
  const signature = encode(
    await crypto.subtle.sign(signing, d.key, handoverMessage(d.publicKey, to)),
  );
  return {from: identity(d), links: [...links, {to, signature}]};
}
export async function verifyHandover(
  input: Handover,
  end: string,
): Promise<Handover> {
  if (
    typeof input?.from !== 'string' ||
    !Array.isArray(input.links) ||
    !input.links.length ||
    input.links.length > maxLinks
  )
    throw Error();
  const via: Handover = {from: input.from, links: []};
  let from = input.from;
  for (const {to, signature} of input.links) {
    if (typeof to !== 'string' || typeof signature !== 'string') throw Error();
    const key = await publicKeyOf(from);
    if (
      encode(await crypto.subtle.exportKey('raw', key)) !== from ||
      !(await crypto.subtle.verify(
        signing,
        key,
        bytes(signature),
        handoverMessage(from, to),
      ))
    )
      throw Error();
    via.links.push({to, signature});
    from = to;
  }
  if (from !== end) throw Error();
  return via;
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
  via?: Handover;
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
const actorOf = (e?: Entry) => e?.via?.from ?? e?.by;
export function role(r: Receipt, key: string) {
  if (actorOf(r.events[0]) === key) return 'Borrower';
  if (actorOf(r.events[1]) === key) return 'Lender';
  return undefined;
}
// The key to use for a loan: the one already in it, otherwise this browser's.
export const actingAs = (r: Receipt, all: Device[]) =>
  all.find((d) => role(r, identity(d))) ?? all[0];
export function choices(r: Receipt, key: string): readonly Step[] {
  const last = r.events.at(-1)?.action ?? 'start';
  const actor = role(r, key);
  if (last === 'start') return flow[last];
  if (last === 'request') return actor ? [] : flow[last];
  const needed = ['approve', 'returned'].includes(last) ? 'Lender' : 'Borrower';
  return actor === needed ? flow[last] : [];
}
// Steps without a handover must keep producing the original bytes, or every
// signature made before backups existed would stop matching.
const signed = (via?: Handover) =>
  via ? [[via.from, via.links.map((x) => [x.to, x.signature])]] : [];
function message(
  r: Receipt,
  action: Step,
  at: string,
  by: string,
  via?: Handover,
) {
  return new TextEncoder().encode(
    JSON.stringify([
      r.format,
      r.id,
      r.borrower,
      r.lender,
      r.subject,
      r.cents,
      r.due,
      r.events.map((x) => [
        x.action,
        x.at,
        x.by,
        x.signature,
        ...signed(x.via),
      ]),
      action,
      at,
      by,
      ...signed(via),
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
  if (!d.key || !choices(r, identity(d)).includes(action)) throw Error();
  const at = new Date().toISOString();
  const by = d.publicKey;
  const signature = encode(
    await crypto.subtle.sign(signing, d.key, message(r, action, at, by, d.via)),
  );
  const entry = {action, at, by, signature, ...(d.via && {via: d.via})};
  return {...r, events: [...r.events, entry]};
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
  for (const {action, at, by, signature, via: claimed} of input.events) {
    if (
      typeof by !== 'string' ||
      typeof signature !== 'string' ||
      typeof at !== 'string' ||
      new Date(at).toISOString() !== at
    )
      throw Error();
    const via = claimed && (await verifyHandover(claimed, by));
    if (!choices(r, via?.from ?? by).includes(action)) throw Error();
    const key = await publicKeyOf(by);
    if (
      encode(await crypto.subtle.exportKey('raw', key)) !== by ||
      !(await crypto.subtle.verify(
        signing,
        key,
        bytes(signature),
        message(r, action, at, by, via),
      ))
    )
      throw Error();
    r.events.push({action, at, by, signature, ...(via && {via})});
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
export interface LocalEntry {
  ledger: string;
  record: Receipt;
}
export async function readBook(id: string) {
  return ((await read<LocalEntry[]>(bookName)) ?? [])
    .filter((row) => row.ledger === id)
    .map((row) => row.record);
}
export async function record(r: Receipt, key: string, ledger: Ledger) {
  if (ledger.currency !== (r.cents ? r.subject : '')) throw Error();
  await change<LocalEntry[]>(bookName, (book = []) => {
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
