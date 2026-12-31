import {useState} from 'react';
import {useLocale} from '../locale';
import {
  exportLoans,
  minPassword,
  restoreLoans,
  WrongPassword,
} from './recovery';
import type {Ledger} from './ledger';

function BackupPassword({name, label}: {name: string; label: string}) {
  const {t} = useLocale();
  return (
    <label>
      {t(label)}
      <input
        name={name}
        type="password"
        autoComplete="new-password"
        required
        minLength={minPassword}
      />
    </label>
  );
}
export function BackupLoans({ledger}: {ledger: Ledger}) {
  const {t} = useLocale();
  const [message, tell] = useState('');
  const [busy, wait] = useState(false);
  return (
    <details className="ledger-extra">
      <summary>{t('Backup')}</summary>
      <form
        className="loan-backup"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          const password = String(data.get('password'));
          if (password !== data.get('repeat')) {
            tell('The passwords do not match.');
            return;
          }
          wait(true);
          tell('');
          try {
            tell(
              (await exportLoans(ledger, password))
                ? 'Backup downloaded. Keep the file and password in separate places.'
                : 'Backup downloaded. Some loans in it can only be read, because this browser cannot sign them or they were restored too many times.',
            );
            form.reset();
          } catch {
            tell('Could not create the backup. Reopen the ledger and try again.');
          } finally {
            wait(false);
          }
        }}
      >
        <small>
          {t(
            'Saves these loans with a recovery key, so you can continue them in another browser. The password locks only the key. Names and amounts stay readable.',
          )}
        </small>
        <BackupPassword name="password" label="Backup password" />
        <BackupPassword name="repeat" label="Repeat password" />
        <small>
          {t(
            'Use at least 12 characters. Anyone with the file and password can sign loan steps as you, and this cannot be cancelled. A forgotten password cannot be reset.',
          )}
        </small>
        <button disabled={busy}>{t('Download backup')}</button>
      </form>
      {message && <p role="status">{t(message)}</p>}
    </details>
  );
}
export function UnlockLoans({
  file,
  reserved,
  restored,
  failed,
}: {
  file: string;
  reserved: string[];
  restored: (ledger: Ledger) => Promise<void>;
  failed: () => void;
}) {
  const {t} = useLocale();
  const [wrong, reject] = useState(false);
  const [busy, wait] = useState(false);
  async function restore(password?: string) {
    wait(true);
    reject(false);
    try {
      await restored(await restoreLoans(file, password, reserved));
    } catch (error) {
      if (error instanceof WrongPassword) reject(true);
      else failed();
    } finally {
      wait(false);
    }
  }
  return (
    <form
      className="loan-backup"
      onSubmit={(e) => {
        e.preventDefault();
        void restore(String(new FormData(e.currentTarget).get('password')));
      }}
    >
      <label>
        {t('Backup password')}
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          autoFocus
        />
      </label>
      {wrong && <p role="alert">{t('Incorrect backup password.')}</p>}
      <div className="loan-actions">
        <button className="primary" disabled={busy}>
          {t('Restore loans')}
        </button>
        <button type="button" disabled={busy} onClick={() => void restore()}>
          {t('Restore to read only')}
        </button>
      </div>
      <small>
        {t(
          'Without the password you can read the loans but not sign new steps. You can restore again later with the password.',
        )}
      </small>
    </form>
  );
}
