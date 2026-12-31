import {useEffect, useState} from 'react';
import {useLocale} from '../locale';
import {localDay, download} from '../model';
import {TableExport} from '../TableExport';
import {useUnsaved} from '../unsaved';
import {keepStorage} from '../persist';
import {BackupLoans} from './LoanBackup';
import {
  actingAs,
  choices,
  deviceCode,
  euros,
  identities,
  identity,
  readBook,
  record,
  role,
  sign,
  verifyReceipt,
  type Ledger,
  type Receipt,
  type Device,
  type Step,
} from './ledger';
import './loans.css';

const status: Record<Step, string> = {
  request: 'Requested',
  approve: 'Approved',
  sent: 'Sent',
  received: 'Received',
  returned: 'Return sent',
  closed: 'Settled',
  decline: 'Declined',
  dispute: 'Disputed',
};
const actions: Record<Step, string> = {
  request: 'Request loan',
  approve: 'Approve',
  decline: 'Decline',
  sent: 'Mark as sent',
  received: 'Confirm received',
  returned: 'Mark as returned',
  closed: 'Confirm return',
  dispute: 'Report not received',
};
export default function Loans({
  ledger,
  back,
}: {
  ledger: Ledger;
  back: () => void;
}) {
  const {t, lang} = useLocale();
  const [mine, setMine] = useState<Device[]>([]);
  // New loans always use this browser's own key.
  const me = mine[0] as Device | undefined;
  const [book, setBook] = useState<Receipt[]>([]);
  const money = !!ledger.currency;
  const [view, change] = useState<'new' | 'import' | 'ledger'>('ledger');
  const [preview, review] = useState<Receipt>();
  const [text, enter] = useState('');
  const [message, tell] = useState('');
  const [busy, wait] = useState(false);
  const [selected, select] = useState('');
  const value = (r: Receipt) =>
    r.cents
      ? (r.cents / 100).toLocaleString(lang, {
          style: 'currency',
          currency: r.subject,
        })
      : r.subject;
  useEffect(() => {
    let live = true;
    Promise.all([identities(), readBook(ledger.id)])
      .then(([d, b]) => {
        if (live) {
          setMine(d);
          setBook(b);
        }
      })
      .catch(() =>
        tell('Enable browser storage and use HTTPS to record loans.'),
      );
    return () => {
      live = false;
    };
  }, []);
  const unsaved = useUnsaved(view === 'new', t('Discard what you typed?'));
  const people = [
    ...new Set(book.flatMap((r) => [r.borrower, r.lender])),
  ].slice(0, 30);
  function go(next: typeof view) {
    change(next);
    review(undefined);
    enter('');
    tell('');
  }
  async function run(fn: () => Promise<void>) {
    wait(true);
    tell('');
    try {
      await fn();
    } catch {
      tell(
        'Could not save. Check the amount, device, file and latest version.',
      );
    } finally {
      wait(false);
    }
  }
  async function save(r: Receipt) {
    const updated = await record(r, identity(actingAs(r, mine)), ledger);
    setBook(updated);
    keepStorage();
    go('ledger');
    select(r.id);
    tell(
      'Saved on this device. Share the latest record privately with your friend.',
    );
  }
  function summary(r: Receipt) {
    return (
      <>
        <h3>{value(r)}</h3>
        <div>
          {t('Borrower')} · <b>{r.borrower}</b>
        </div>
        <div>
          {t('Lender')} · <b>{r.lender}</b>
        </div>
        {r.due && (
          <div
            className={
              r.due < localDay() && r.events.at(-1)?.action === 'received'
                ? 'danger'
                : ''
            }
          >
            {t('Expected return')} · {r.due}
          </div>
        )}
        <ol>
          {r.events.map((e) => (
            <li key={e.action}>
              {t(status[e.action])} · {new Date(e.at).toLocaleString(lang)}
              <small>
                {e.via && (
                  <>
                    {t('Continued from a backup')} · {deviceCode(e.via.from)} →{' '}
                  </>
                )}
                {deviceCode(e.by)}
              </small>
            </li>
          ))}
        </ol>
      </>
    );
  }
  return (
    <div className="loans">
      <button onClick={back} disabled={busy}>
        ← {t('Ledgers')}
      </button>
      <h1>{ledger.name}</h1>
      <b>
        {t('Loans between friends')} · {ledger.currency || t('Other loans')}
      </b>
      <p>
        {t(
          'Request → Approve → Send → Confirm receipt → Return → Confirm return',
        )}
      </p>
      <small>
        {t(
          'No money moves here. Each person uses a separate device or browser profile. Send the updated file privately after every step. There is no automatic delivery.',
        )}
      </small>
      <fieldset disabled={busy || !me}>
        <div className="loan-actions">
          {(['new', 'import', 'ledger'] as const).map((v, i) => (
            <button
              key={v}
              aria-pressed={view === v}
              onClick={() => unsaved.confirmLeave() && go(v)}
            >
              {t(['Request loan', 'Open record', 'My loans'][i])}
            </button>
          ))}
        </div>
        {me && (
          <small>
            {t('Your device code')} · <b>{deviceCode(me.publicKey)}</b>
          </small>
        )}
        {message && <p role="status">{t(message)}</p>}
        {view === 'new' && (
          <form
            onChange={unsaved.mark}
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const field = (k: string) => String(f.get(k) ?? '').trim();
              void run(async () =>
                save(
                  await sign(
                    {
                      format: 'klikeraj-loan-v1',
                      id: crypto.randomUUID(),
                      borrower: field('borrower'),
                      lender: field('lender'),
                      subject: money ? ledger.currency : field('subject'),
                      cents: money ? euros(field('amount')) : 0,
                      due: field('due'),
                      events: [],
                    },
                    'request',
                    me!,
                  ),
                ),
              );
            }}
          >
            {money ? (
              <label>
                {t('Amount')} ({ledger.currency})
                <input
                  name="amount"
                  inputMode="decimal"
                  pattern="[0-9]{1,9}([.,][0-9]{1,2})?"
                  placeholder="10,00"
                  required
                />
              </label>
            ) : (
              <label>
                {t('Description and quantity')}
                <input name="subject" maxLength={120} required />
              </label>
            )}
            <label>
              {t('Your name')}
              <input
                name="borrower"
                required
                maxLength={80}
                list="loan-people"
              />
            </label>
            <label>
              {t('Lender')}
              <input name="lender" required maxLength={80} list="loan-people" />
              <datalist id="loan-people">
                {people.map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </label>
            <label>
              {t('Expected return')}
              <input name="due" type="date" min={localDay()} />
            </label>
            <button className="primary">{t('Create request')}</button>
          </form>
        )}
        {view === 'import' && (
          <>
            <label>
              {t('Open a Klikeraj loan file')}
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  review(undefined);
                  enter('');
                  if (file)
                    void run(async () => {
                      if (file.size > 48000) throw Error();
                      review(await verifyReceipt(await file.text()));
                    });
                }}
              />
            </label>
            <details>
              <summary>{t('Paste record')}</summary>
              <textarea
                value={text}
                onChange={(e) => {
                  review(undefined);
                  enter(e.target.value);
                }}
                maxLength={16000}
              />
              <button
                onClick={() =>
                  run(async () => review(await verifyReceipt(text)))
                }
              >
                {t('Review record')}
              </button>
            </details>
            {preview && (
              <article>
                {summary(preview)}
                <p>
                  {t(
                    'Compare the other device code directly with your friend. A signature verifies a device, not a person or payment.',
                  )}
                </p>
                <button
                  className="primary"
                  onClick={() => run(() => save(preview))}
                >
                  {t('Accept record for review')}
                </button>
              </article>
            )}
          </>
        )}
        {view === 'ledger' && me && (
          <>
            {!book.length && (
              <p>
                {t('Start a request or open the file your friend sent you.')}
              </p>
            )}
            {book.map((r) => {
              const last = r.events.at(-1)!;
              const acting = actingAs(r, mine);
              const next = choices(r, identity(acting));
              // Once a step was taken here, this copy is up to date.
              const reminder =
                acting.via &&
                !(acting.key && r.events.some((e) => e.by === acting.publicKey));
              const body = JSON.stringify(r);
              const file =
                'klikeraj-' +
                r.id.slice(0, 8) +
                '-' +
                r.events.length +
                '.json';
              return (
                <details
                  key={r.id}
                  open={selected === r.id}
                  onToggle={(e) => {
                    if (e.currentTarget.open) select(r.id);
                  }}
                >
                  <summary>
                    {value(r)} ·{' '}
                    {role(r, identity(acting)) === 'Borrower'
                      ? r.lender
                      : r.borrower}{' '}
                    · {t(status[last.action])}
                  </summary>
                  {summary(r)}
                  {next.length === 0 &&
                    ['request', 'sent', 'received', 'returned'].includes(
                      last.action,
                    ) && (
                      <p>{t('Waiting for your friend’s updated record.')}</p>
                    )}
                  {!!next.length && reminder && (
                    <p>
                      {t(
                        acting.key
                          ? 'Restored from a backup. Open your friend’s latest file before you take a step.'
                          : 'Restored to read only. Restore the backup again with its password to take a step.',
                      )}
                    </p>
                  )}
                  <div className="loan-actions">
                    {(acting.key ? next : []).map((action) => (
                      <button
                        key={action}
                        className={action === next[0] ? 'primary' : ''}
                        onClick={() => {
                          if (
                            confirm(t(actions[action]) + ' · ' + value(r) + '?')
                          )
                            void run(async () =>
                              save(await sign(r, action, acting)),
                            );
                        }}
                      >
                        {t(actions[action])}
                      </button>
                    ))}
                  </div>
                  <div className="loan-actions">
                    <button onClick={() => download(file, body)}>
                      {t('Download record')}
                    </button>
                    <button
                      onClick={() =>
                        run(async () => {
                          await navigator.clipboard.writeText(body);
                          tell(
                            'Record copied. Send privately and open with Paste record.',
                          );
                        })
                      }
                    >
                      {t('Copy record')}
                    </button>
                    {navigator.canShare?.({
                      files: [
                        new File([body], file, {type: 'application/json'}),
                      ],
                    }) && (
                      <button
                        onClick={() =>
                          run(() =>
                            navigator.share({
                              files: [
                                new File([body], file, {
                                  type: 'application/json',
                                }),
                              ],
                            }),
                          )
                        }
                      >
                        {t('Share')}
                      </button>
                    )}
                  </div>
                </details>
              );
            })}
            {!!book.length && (
              <TableExport
                file="loans.csv"
                rows={[
                  [
                    'ID',
                    'Borrower',
                    'Lender',
                    'Amount ' + ledger.currency,
                    'Description',
                    'Due',
                    'Status',
                    'Updated UTC',
                  ],
                  ...book.map((r) => [
                    r.id,
                    r.borrower,
                    r.lender,
                    r.cents ? r.cents / 100 : null,
                    r.subject,
                    r.due,
                    status[r.events.at(-1)!.action],
                    r.events.at(-1)!.at,
                  ]),
                ]}
              />
            )}
            <BackupLoans ledger={ledger} />
          </>
        )}
      </fieldset>
      <small>
        {t(
          'Files include names, terms and signed history in plain text. Clearing browser data removes your signing key. Download a backup first.',
        )}
      </small>
    </div>
  );
}
