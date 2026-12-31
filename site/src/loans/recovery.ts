import {change} from '../records';
import {download, isObject, localDay} from '../model';
import {
  actingAs,
  addRecovered,
  algorithm,
  bookName,
  bytes,
  currencies,
  encode,
  extend,
  handOver,
  identities,
  identity,
  listLedgers,
  listRestored,
  maxLinks,
  publicKeyOf,
  readBook,
  signing,
  verifyHandover,
  verifyReceipt,
  type Device,
  type Ledger,
  type LocalEntry,
  type Receipt,
} from './ledger';

// The records stay readable. Only the recovery key is encrypted, so a
// forgotten password costs the ability to sign and not the records.
const format = 'klikeraj-loan-backup-v1';
export const minPassword = 12;

async function lock(password: string, salt: Uint8Array<ArrayBuffer>) {
  // Different keyboards can produce different bytes for the same letters.
  const text = new TextEncoder().encode(password.normalize('NFKC'));
  return crypto.subtle.deriveKey(
    {name: 'PBKDF2', salt, hash: 'SHA-256', iterations: 600000},
    await crypto.subtle.importKey('raw', text, 'PBKDF2', false, ['deriveKey']),
    {name: 'AES-GCM', length: 256},
    false,
    ['wrapKey', 'unwrapKey'],
  );
}
const random = (size: number) => crypto.getRandomValues(new Uint8Array(size));

export async function packLoans(ledger: Ledger, password: string) {
  if (password.length < minPassword) throw Error();
  // This key can be exported, so it exists only while the file is made.
  const pair = (await crypto.subtle.generateKey(algorithm, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const publicKey = encode(await crypto.subtle.exportKey('raw', pair.publicKey));
  const all = await identities();
  const usable = all.filter(
    (d) => d.key && (d.via?.links.length ?? 0) < maxLinks,
  );
  const via = await Promise.all(usable.map((d) => handOver(d, publicKey)));
  const salt = random(16);
  const iv = random(12);
  const data = await crypto.subtle.wrapKey(
    'pkcs8',
    pair.privateKey,
    await lock(password, salt),
    {name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(publicKey)},
  );
  const records = await readBook(ledger.id);
  return {
    // False when some loan here cannot be continued from this file.
    complete: records.every((r) => usable.includes(actingAs(r, all))),
    file: JSON.stringify({
      format,
      name: ledger.name,
      currency: ledger.currency,
      records,
      key: {
        publicKey,
        via,
        salt: encode(salt.buffer),
        iv: encode(iv.buffer),
        data: encode(data),
      },
    }),
  };
}
export async function exportLoans(ledger: Ledger, password: string) {
  const {file, complete} = await packLoans(ledger, password);
  const name = ledger.name.replace(/[^\p{L}\p{N}]+/gu, '-');
  download('loans-' + name + '-' + localDay() + '.json', file);
  return complete;
}
export function isLoanBackup(raw: string) {
  try {
    const data: unknown = JSON.parse(raw);
    return isObject(data) && data.format === format;
  } catch {
    return false;
  }
}

export class WrongPassword extends Error {}

// Files are untrusted. Check every signature before anything is saved.
export async function unpackLoans(raw: string, password?: string) {
  const data: unknown = JSON.parse(raw);
  if (
    !isObject(data) ||
    data.format !== format ||
    typeof data.name !== 'string' ||
    !data.name.trim() ||
    data.name.length > 70 ||
    typeof data.currency !== 'string' ||
    (data.currency && !currencies.includes(data.currency)) ||
    !Array.isArray(data.records) ||
    !isObject(data.key)
  )
    throw Error();
  const {publicKey, salt, iv, data: locked, via} = data.key;
  if (
    typeof publicKey !== 'string' ||
    typeof salt !== 'string' ||
    typeof iv !== 'string' ||
    typeof locked !== 'string' ||
    !Array.isArray(via) ||
    !via.length
  )
    throw Error();
  const chains = await Promise.all(
    via.map((x) => verifyHandover(x, publicKey)),
  );
  let key: CryptoKey | undefined;
  if (password !== undefined) {
    const secret = await lock(password, bytes(salt));
    try {
      key = await crypto.subtle.unwrapKey(
        'pkcs8',
        bytes(locked),
        secret,
        {
          name: 'AES-GCM',
          iv: bytes(iv),
          additionalData: new TextEncoder().encode(publicKey),
        },
        algorithm,
        false,
        ['sign'],
      );
    } catch {
      throw new WrongPassword();
    }
    const probe = random(16);
    const signature = await crypto.subtle.sign(signing, key, probe);
    const matching = await publicKeyOf(publicKey);
    if (!(await crypto.subtle.verify(signing, matching, signature, probe)))
      throw Error();
  }
  const devices: Device[] = chains.map((x) => ({key, publicKey, via: x}));
  const records: Receipt[] = [];
  for (const item of data.records) {
    const r = await verifyReceipt(JSON.stringify(item));
    if (
      data.currency !== (r.cents ? r.subject : '') ||
      records.some((x) => x.id === r.id)
    )
      throw Error();
    records.push(r);
  }
  return {name: data.name.trim(), currency: data.currency, records, devices};
}

// Returns the ledger to open. Never replaces a longer or different history.
export async function restoreLoans(
  raw: string,
  password: string | undefined,
  reserved: string[] = [],
): Promise<Ledger> {
  const saved = await unpackLoans(raw, password);
  await addRecovered(saved.devices);
  const all = await identities();
  const ledger: Ledger = {
    custom: false,
    name: saved.name,
    currency: saved.currency,
    id: crypto.randomUUID(),
  };
  const ledgers = await listLedgers();
  const listed = new Set(ledgers.map((l) => l.id));
  let added = 0;
  let home: string | undefined;
  await change<LocalEntry[]>(bookName, (old = []) => {
    // An interrupted restore can leave rows that no ledger shows.
    const rows = old.filter((row) => listed.has(row.ledger));
    added = 0;
    for (const r of saved.records) {
      const i = rows.findIndex((row) => row.record.id === r.id);
      if (i < 0) {
        rows.push({ledger: ledger.id, record: r});
        added++;
        continue;
      }
      home ??= rows[i].ledger;
      try {
        extend([rows[i].record], r, identity(actingAs(r, all)));
        rows[i] = {...rows[i], record: r};
      } catch {
        // The copy in this browser is as new, or went another way. Keep it.
      }
    }
    return rows;
  });
  const existing = ledgers.find((l) => l.id === home);
  if (!added && existing) return existing;
  try {
    await listRestored(ledger, reserved);
  } catch (error) {
    await change<LocalEntry[]>(bookName, (old = []) =>
      old.filter((row) => row.ledger !== ledger.id),
    );
    throw error;
  }
  return ledger;
}
