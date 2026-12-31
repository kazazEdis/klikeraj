import {useLocale} from '../locale';
import {summarize} from '../loans/entries';
import type {Book} from '../loans/workflow';
import {settle} from './ledgers';
import {choose} from './merge';
import {begin, schedule, useDrive} from './session';
import './account.css';

export function DriveStatus() {
  const {t, lang} = useLocale();
  const drive = useDrive();
  if (!drive.account) return null;
  const status = !drive.signedIn
    ? 'Log in to resume sync'
    : drive.busy
      ? 'Syncing…'
      : drive.error
        ? 'Sync paused'
        : 'Synced';
  return (
    <div className="drive-status">
      <div className="row">
        <span>
          {t('Google Drive')} · <span role="status">{t(status)}</span>
          {drive.synced && (
            <small>
              {t('Last synced')}{' '}
              <time dateTime={drive.synced}>
                {new Date(drive.synced).toLocaleString(lang, {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
              </time>
            </small>
          )}
        </span>
        <button
          disabled={drive.busy || (!drive.signedIn && !drive.ready)}
          onClick={() => (drive.signedIn ? schedule(0) : void begin())}
        >
          {t(drive.signedIn ? 'Sync now' : 'Log in')}
        </button>
      </div>
      {drive.error && <p role="alert">{t(drive.error)}</p>}
      {!!drive.unreadable.length && (
        <p role="alert">
          {t(
            'These records cannot be read in Google Drive. Your copies here are unchanged:',
          )}{' '}
          {drive.unreadable.map((x) => t(x)).join(', ')}
        </p>
      )}
      {drive.replaced && (
        <p role="status">
          {t(
            'A backup was restored on another device. What was here before is in the inventory under Import & export, Local recovery points.',
          )}
        </p>
      )}
    </div>
  );
}

// Asks once about each entry that was changed on two devices.
export function DriveClashes({
  ledger,
  book,
  save,
  busy,
}: {
  ledger: string;
  book: Book;
  save: (next: Book, stay?: boolean) => Promise<boolean>;
  busy: boolean;
}) {
  const {t, lang} = useLocale();
  const drive = useDrive();
  const versions = [...book.entries, ...(book.history ?? [])];
  return (drive.clashes[ledger] ?? []).map((clash) => {
    const other = versions.find(
      (x) => x.id === clash.id && x.from === clash.from,
    );
    const current = book.entries.find((x) => x.id === clash.id);
    if (!other || !current || other === current) return null;
    const waiting = busy || drive.busy;
    const line = (row: typeof current) => {
      const {title, amount, meta} = summarize(book, row, lang);
      return [title, amount, meta].filter(Boolean).join(' · ');
    };
    return (
      <div key={clash.id} role="status" className="drive-status">
        <b>{t('This entry was changed on two devices.')}</b>
        <span>
          {t('Shown now')}: {line(current)}
        </span>
        <span>
          {t('Other version')}: {line(other)}
        </span>
        <div className="loan-actions">
          <button
            disabled={waiting}
            onClick={() => void settle(ledger, clash.id)}
          >
            {t('Keep this one')}
          </button>
          <button
            disabled={waiting}
            onClick={async () => {
              if (await save(choose(book, clash), true))
                await settle(ledger, clash.id);
            }}
          >
            {t('Use the other')}
          </button>
        </div>
      </div>
    );
  });
}
