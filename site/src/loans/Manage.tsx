import {useState} from 'react';
import {read} from '../records';
import {useLocale} from '../locale';
import {bookKey, exportLedger} from './backup';
import {deleteLedger, renameLedger, type Ledger} from './ledger';
import {passcode, type Book} from './workflow';
import {Password} from './WorkflowControls';

export default function Manage({
  ledger,
  book,
  reserved,
  renamed,
  removed,
}: {
  ledger: Ledger;
  book: Book;
  reserved: string[];
  renamed: (name: string) => void;
  removed: () => void;
}) {
  const {t} = useLocale();
  const [message, tell] = useState('');
  const [deleting, confirm] = useState(false);
  const [busy, wait] = useState(false);
  const filled = !!book.entries.length;
  async function submit(
    event: React.FormEvent<HTMLFormElement>,
    failure: string,
    action: (data: FormData) => Promise<void>,
  ) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    wait(true);
    tell('');
    try {
      if (
        book.guard &&
        (await passcode(
          String(data.get('password')),
          book.salt ?? bookKey(ledger.id),
        )) !== book.guard
      ) {
        tell('Incorrect manager password.');
        return;
      }
      await action(data);
    } catch {
      tell(failure);
    } finally {
      wait(false);
    }
  }
  return (
    <details className="ledger-extra">
      <summary>{t('Backup, rename or delete')}</summary>
      {!!book.fields.length && (
        <div className="field-box">
          <button onClick={() => exportLedger(ledger, book)}>
            {t('Download full backup')}
          </button>
          <small>
            {t(
              'A full backup keeps fields, steps, history and photos in readable form. Store it privately. Restore it under New ledger.',
            )}
          </small>
        </div>
      )}
      <form
        onSubmit={(e) =>
          submit(
            e,
            'Choose a unique name and allow browser storage.',
            async (data) => {
              const name = String(data.get('name')).trim();
              await renameLedger(ledger.id, name, reserved);
              renamed(name);
              tell('Ledger renamed.');
            },
          )
        }
      >
        <label>
          {t('Ledger name')}
          <input
            name="name"
            required
            maxLength={70}
            defaultValue={ledger.name}
          />
        </label>
        {book.guard && <Password />}
        <button disabled={busy}>{t('Rename')}</button>
      </form>
      {!deleting ? (
        <button
          className="danger"
          onClick={() => {
            confirm(true);
            tell('');
          }}
        >
          {t('Delete ledger')}
        </button>
      ) : (
        <form
          onSubmit={(e) =>
            submit(
              e,
              'Could not delete. Reopen the ledger for the latest changes.',
              async () => {
                // Another tab may have saved entries this screen never showed.
                const latest = await read<Book>(bookKey(ledger.id));
                if ((latest?.revision ?? 0) !== book.revision) throw Error();
                if (filled) exportLedger(ledger, book);
                await deleteLedger(ledger.id);
                removed();
              },
            )
          }
        >
          <p>
            {t(
              filled
                ? 'Delete this ledger with all entries, history and photos? A full backup will download first.'
                : 'Delete this empty ledger?',
            )}
          </p>
          {book.guard && <Password />}
          <div className="loan-actions">
            <button className="danger" disabled={busy}>
              {t('Delete ledger')}
            </button>
            <button type="button" onClick={() => confirm(false)}>
              {t('Cancel')}
            </button>
          </div>
        </form>
      )}
      {message && <p role="status">{t(message)}</p>}
    </details>
  );
}
