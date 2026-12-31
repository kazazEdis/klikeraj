// @vitest-environment node
import {beforeEach, expect, test, vi} from 'vitest';
import {
  actingAs,
  addLedger,
  choices,
  device,
  identities,
  identity,
  listLedgers,
  maxLinks,
  readBook,
  record,
  role,
  sign,
  verifyReceipt,
  type Ledger,
  type Receipt,
  type Step,
} from './ledger';
import {
  isLoanBackup,
  packLoans,
  restoreLoans,
  unpackLoans,
  WrongPassword,
} from './recovery';

// Each browser has its own storage. Switching swaps the active one.
const browser = vi.hoisted(() => ({db: new Map<string, unknown>()}));
vi.mock('idb-keyval', () => ({
  get: async (k: string) => browser.db.get(k),
  set: async (k: string, v: unknown) => void browser.db.set(k, v),
  del: async (k: string) => void browser.db.delete(k),
  update: async (k: string, fn: (v: unknown) => unknown) =>
    void browser.db.set(k, fn(browser.db.get(k))),
}));
type Db = Map<string, unknown>;
let ana: Db, ivan: Db;
beforeEach(() => {
  ana = new Map();
  ivan = new Map();
});
const password = 'long enough password';
async function on<T>(db: Db, fn: () => Promise<T>) {
  browser.db = db;
  return fn();
}
const start = (): Receipt => ({
  format: 'klikeraj-loan-v1',
  id: crypto.randomUUID(),
  borrower: 'Ana',
  lender: 'Ivan',
  subject: 'EUR',
  cents: 1000,
  due: '',
  events: [],
});
const ledgerOf = async (): Promise<Ledger> =>
  (await listLedgers())[0] ?? (await addLedger('Friends', 'EUR'));
// Take a step the way the screen does, then save and return the shared file.
const step = (db: Db, r: Receipt, action: Step) =>
  on(db, async () => {
    const d = actingAs(r, await identities());
    const next = await sign(r, action, d);
    await record(next, identity(d), await ledgerOf());
    return verifyReceipt(JSON.stringify(next));
  });
const receive = (db: Db, r: Receipt) =>
  on(db, async () => {
    const d = actingAs(r, await identities());
    return record(r, identity(d), await ledgerOf());
  });
const backup = (db: Db) =>
  on(db, async () => (await packLoans(await ledgerOf(), password)).file);
const restore = (db: Db, file: string, secret: string | undefined = password) =>
  on(db, () => restoreLoans(file, secret));
async function sent() {
  let r = await step(ana, start(), 'request');
  r = await step(ivan, r, 'approve');
  r = await step(ivan, r, 'sent');
  await receive(ana, r);
  return r;
}

test('a borrower continues an open loan after losing the browser', async () => {
  let r = await sent();
  const file = await backup(ana);
  const lost = (await on(ana, device)).publicKey;
  ana = new Map();
  const ledger = await restore(ana, file);
  expect(ledger).toMatchObject({name: 'Friends', currency: 'EUR'});
  expect(await on(ana, () => readBook(ledger.id))).toEqual([r]);
  r = await step(ana, r, 'received');
  expect(r.events[3].by).not.toBe(lost);
  expect(r.events[3].via?.from).toBe(lost);
  await receive(ivan, r);
  r = await step(ana, r, 'returned');
  r = await step(ivan, r, 'closed');
  await receive(ana, r);
  expect(role(r, lost)).toBe('Borrower');
});
test('a lender continues too, through repeated restores', async () => {
  let r = await sent();
  for (let i = 0; i < 2; i++) {
    const file = await backup(ivan);
    ivan = new Map();
    await restore(ivan, file);
  }
  r = await step(ana, r, 'received');
  r = await step(ana, r, 'returned');
  await receive(ivan, r);
  r = await step(ivan, r, 'closed');
  expect(r.events[5].via?.links).toHaveLength(2);
});
test('an old backup continues a loan made after it', async () => {
  const file = await backup(ana);
  const r = await sent();
  ana = new Map();
  await restore(ana, file);
  await receive(ana, r);
  await expect(step(ana, r, 'received')).resolves.toBeTruthy();
});
test('a restored browser cannot approve its own request', async () => {
  const r = await step(ana, start(), 'request');
  const file = await backup(ana);
  for (const secret of [password, undefined]) {
    ana = new Map();
    await on(ana, () => restoreLoans(file, secret));
    const d = await on(ana, async () => actingAs(r, await identities()));
    expect(choices(r, identity(d))).toEqual([]);
  }
});
test('without the password records are readable but cannot be signed', async () => {
  const r = await sent();
  const file = await backup(ana);
  ana = new Map();
  await expect(restore(ana, file, 'some other password')).rejects.toThrow(
    WrongPassword,
  );
  expect(ana.size).toBe(0);
  const ledger = await on(ana, () => restoreLoans(file, undefined));
  expect(await on(ana, () => readBook(ledger.id))).toEqual([r]);
  await expect(step(ana, r, 'received')).rejects.toThrow();
  // The password can still be added later, without duplicating the loans.
  expect((await restore(ana, file)).id).toBe(ledger.id);
  expect(await on(ana, listLedgers)).toHaveLength(1);
  await expect(step(ana, r, 'received')).resolves.toBeTruthy();
});
test('restoring never replaces a newer history', async () => {
  const r = await sent();
  const file = await backup(ana);
  const newer = await step(ana, r, 'received');
  const ledger = await restore(ana, file);
  expect(await on(ana, listLedgers)).toEqual([ledger]);
  expect(await on(ana, () => readBook(ledger.id))).toEqual([newer]);
  // The original key still works, so the restored one is not needed.
  expect(await on(ana, identities)).toHaveLength(1);
});
test('restoring brings an older copy forward', async () => {
  const r = await step(ana, start(), 'request');
  const old = new Map(ana);
  const approved = await step(ivan, r, 'approve');
  await receive(ana, approved);
  const file = await backup(ana);
  const ledger = await restore(old, file);
  expect(await on(old, () => readBook(ledger.id))).toEqual([approved]);
});
test('rows from an interrupted restore do not block the next one', async () => {
  const r = await sent();
  const file = await backup(ana);
  ana = new Map([
    ['klikeraj-loans-v1', [{ledger: 'never listed', record: r}]],
  ]);
  const ledger = await restore(ana, file);
  expect(await on(ana, () => readBook(ledger.id))).toEqual([r]);
});
test('only one of two conflicting steps is accepted by the friend', async () => {
  const r = await sent();
  const file = await backup(ana);
  const copy: Db = new Map();
  await restore(copy, file);
  await receive(ivan, await step(ana, r, 'received'));
  const other = await step(copy, r, 'dispute');
  await expect(receive(ivan, other)).rejects.toThrow();
});
test('a handover cannot be removed, swapped or forged', async () => {
  let r = await sent();
  const file = await backup(ana);
  ana = new Map();
  await restore(ana, file);
  r = await step(ana, r, 'received');
  const altered = (change: (event: any) => void) => {
    const copy = structuredClone(r);
    change(copy.events[3]);
    return verifyReceipt(JSON.stringify(copy));
  };
  const lender = r.events[1].by;
  await expect(altered(() => {})).resolves.toEqual(r);
  await expect(altered((e) => delete e.via)).rejects.toThrow();
  await expect(altered((e) => (e.via.from = lender))).rejects.toThrow();
  await expect(altered((e) => (e.via.links = []))).rejects.toThrow();
  await expect(altered((e) => (e.via.links[0].to = lender))).rejects.toThrow();
  await expect(
    altered((e) => (e.via.links = Array(maxLinks + 1).fill(e.via.links[0]))),
  ).rejects.toThrow();
});
test('damaged backups are rejected and nothing is saved', async () => {
  await sent();
  const file = await backup(ana);
  expect(isLoanBackup(file)).toBe(true);
  expect(isLoanBackup('{"format":"klikeraj-ledger-v1"}')).toBe(false);
  expect(isLoanBackup('not json')).toBe(false);
  const empty: Db = new Map();
  const altered = (change: (data: any) => void) => {
    const data = JSON.parse(file);
    change(data);
    return restore(empty, JSON.stringify(data));
  };
  const cases: ((d: any) => void)[] = [
    (d) => (d.records[0].cents = 999999),
    (d) => (d.currency = 'USD'),
    (d) => (d.records = [d.records[0], d.records[0]]),
    (d) => (d.name = ' '),
    (d) => (d.key.via = []),
    (d) => (d.key.via[0].from = d.records[0].events[1].by),
    (d) => (d.key.data = 'AAAA' + d.key.data.slice(4)),
  ];
  for (const change of cases) {
    await expect(altered(change)).rejects.toThrow();
    expect(empty.size).toBe(0);
  }
});
test('the file hides the key, and restored keys cannot be exported', async () => {
  await sent();
  const file = await backup(ana);
  await expect(
    on(ana, async () => packLoans(await ledgerOf(), 'short')),
  ).rejects.toThrow();
  const {devices} = await unpackLoans(file, password);
  expect(devices[0].key!.extractable).toBe(false);
  // Accented letters may arrive composed or decomposed.
  const accented = 'lozinka čćžšđ 123';
  const other = await on(ana, async () =>
    packLoans(await ledgerOf(), accented.normalize('NFD')),
  );
  await expect(
    unpackLoans(other.file, accented.normalize('NFC')),
  ).resolves.toBeTruthy();
});
test('files and signatures made before backups existed still verify', async () => {
  const old = '{"format":"klikeraj-loan-v1","id":"762c6c31-b31a-4028-b8ea-f928cc7a7b5a","borrower":"Ana","lender":"Ivan","subject":"EUR","cents":1000,"due":"2026-12-31","events":[{"action":"request","at":"2026-12-31T13:43:57.175Z","by":"BJ5GtkssWcH4dHCP4BDaJi1rNQTqTwJ0s2qzjjUNWMO1mc7VL3HbMAJHpWMjbeQjGWcl2QVwavCPzgHEzrABuCw=","signature":"sa9Wy9GvjJ4ueTuws03vB2WKbuZPIXw2xPP2+UE8/s14wty9+J+0W0w8P+hVUbL3y3cjuPebxWLV0vhehOFFLw=="},{"action":"approve","at":"2026-12-31T13:43:57.176Z","by":"BCqsZE8lCad5uSoOpBYCkc6i1CvS6Xm22hfRYvIXwiaarySQ8pO5EZvoipFKVDdB23wsTdzmmGi/bm0shAkCQ2A=","signature":"vAI4FtEAOVxmLck1jlmTAYJUrt+0yMyTqHOk+jioaWpFX/DQ7rbJkxbTD4ftYkxIe0mz4OGQqZ2QWmsR0kU2PQ=="},{"action":"sent","at":"2026-12-31T13:43:57.179Z","by":"BCqsZE8lCad5uSoOpBYCkc6i1CvS6Xm22hfRYvIXwiaarySQ8pO5EZvoipFKVDdB23wsTdzmmGi/bm0shAkCQ2A=","signature":"5fx9vMCo01yihUuOAKwPszfw7jLgoLIIdPQ6mL+EDBDmSsUj3KU76L+kKdcCUNd9LDEkDaKO0nS1TaEmzOrtaQ=="},{"action":"received","at":"2026-12-31T13:43:57.179Z","by":"BJ5GtkssWcH4dHCP4BDaJi1rNQTqTwJ0s2qzjjUNWMO1mc7VL3HbMAJHpWMjbeQjGWcl2QVwavCPzgHEzrABuCw=","signature":"NSBPtzjPTbWnpHbTD/XC4weHOTXFBYNyApKPfMZdCLIY0Hb3hoLmIVrWP2cimk3I/dVPXJlRXnddT2oUOs5fTQ=="}]}';
  await expect(verifyReceipt(old)).resolves.toEqual(JSON.parse(old));
});
