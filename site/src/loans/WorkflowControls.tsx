import {useState} from 'react';
import {useLocale} from '../locale';
import {TableExport} from '../TableExport';
import {compress} from '../photo';
import {Handle, reorder} from '../Sortable';
import {relink, stage, type Stage, type Book, type Entry} from './workflow';
export function Designer({
  stages,
  set,
  book,
}: {
  stages: Stage[];
  set: (v: Stage[]) => void;
  book: Book;
}) {
  const {t} = useLocale();
  return (
    <>
      <small>
        {t(
          'Entries start at the first status. Select permitted next steps for each status. Leave the last step empty to finish.',
        )}
      </small>
      <div className="sort-list">
        {stages.map((s, i) => {
          function change(patch: Partial<Stage>) {
            set(stages.map((x) => (x === s ? {...s, ...patch} : x)));
          }
          return (
            <div key={s.id} className="field-box" data-sort={s.id}>
              <div className="field-row">
                {stages.length > 1 && (
                  <Handle
                    name={s.name || t('Status') + ' ' + (i + 1)}
                    move={(from, to) =>
                      set(
                        relink(
                          stages,
                          reorder(
                            stages,
                            stages.findIndex((x) => x.id === from),
                            stages.findIndex((x) => x.id === to),
                          ),
                        ),
                      )
                    }
                  />
                )}
                <label>
                  {i + 1}. {t('Status')}
                  <input
                    required
                    maxLength={60}
                    value={s.name}
                    onChange={(e) => change({name: e.target.value})}
                  />
                </label>
              </div>
              <details className="ledger-rules">
                <summary>{t('Rules')}</summary>
                <b>{t('Allowed next steps')}</b>
                <div className="loan-actions">
                  {stages
                    .filter((x) => x !== s)
                    .map((x) => (
                      <label key={x.id}>
                        <input
                          type="checkbox"
                          checked={s.next.includes(x.id)}
                          onChange={(e) =>
                            change({
                              next: e.target.checked
                                ? [...s.next, x.id]
                                : s.next.filter((id) => id !== x.id),
                            })
                          }
                        />{' '}
                        {x.name}
                      </label>
                    ))}
                </div>
                <b>{t('Required on save')}</b>
                <div className="loan-actions">
                  {(['note', 'photo', 'confirm', 'restricted'] as const).map(
                    (k, j) => (
                      <label key={k}>
                        <input
                          type="checkbox"
                          checked={s[k]}
                          onChange={(e) => change({[k]: e.target.checked})}
                        />{' '}
                        {t(
                          [
                            'Notes',
                            'Photo',
                            'Confirmation',
                            'Manager password',
                          ][j],
                        )}
                      </label>
                    ),
                  )}
                </div>
                {![...book.entries, ...(book.history ?? [])].some(
                  (x) => x.stage === s.id,
                ) && (
                  <button
                    type="button"
                    onClick={() =>
                      set(
                        stages
                          .filter((x) => x !== s)
                          .map((x) => ({
                            ...x,
                            next: x.next.filter((id) => id !== s.id),
                          })),
                      )
                    }
                  >
                    {t('Remove')}
                  </button>
                )}
              </details>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        onClick={() => {
          const added = stage();
          set([
            ...stages.map((s, i) =>
              i === stages.length - 1 ? {...s, next: [...s.next, added.id]} : s,
            ),
            added,
          ]);
        }}
      >
        + {t('Add status')}
      </button>
      {!book.guard && stages.some((x) => x.restricted) && (
        <>
          <small>
            {t(
              'Set a local manager password for setup, archiving and restricted saves. Anyone with browser storage access can bypass this. No password recovery.',
            )}
          </small>
          <Password setup />
        </>
      )}
    </>
  );
}
export function Password({setup = false}: {setup?: boolean}) {
  const {t} = useLocale();
  return (
    <label>
      {t('Manager password')}
      <input
        name="password"
        type="password"
        autoComplete={setup ? 'new-password' : 'current-password'}
        required
        minLength={8}
      />
    </label>
  );
}
export function Photo({
  name,
  value,
  required,
}: {
  name: string;
  value?: string;
  required?: boolean;
}) {
  const {t} = useLocale();
  const [src, set] = useState(value);
  const [pending, wait] = useState(false);
  const [error, fail] = useState(false);
  return (
    <span>
      <input type="hidden" name={name} value={src ?? ''} />
      {src && <img src={src} width="120" alt={t('Photo')} />}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={pending}
        required={required && !src}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
            fail(true);
            return;
          }
          wait(true);
          fail(false);
          compress(file)
            .then(set, () => fail(true))
            .finally(() => wait(false));
        }}
      />
      {error && (
        <small role="alert">{t('Choose a JPEG, PNG or WebP photo.')}</small>
      )}
      {(pending || error) && (
        <input type="hidden" name="invalidPhoto" value="1" />
      )}
      {(src || error) && (
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            set('');
            fail(false);
          }}
        >
          {t('Remove photo')}
        </button>
      )}
    </span>
  );
}
export function History({book}: {book: Book}) {
  const {t} = useLocale();
  const all = [...book.entries, ...(book.history ?? [])].sort((a, b) =>
    (b.from ?? '').localeCompare(a.from ?? ''),
  );
  return (
    <details>
      <summary>
        {t('History')} · {all.length}
      </summary>
      <small>
        {t('Spreadsheet exports omit images. Photos remain in this browser.')}
      </small>
      <TableExport
        file="history.csv"
        rows={[
          [
            'ID',
            'From UTC',
            'Until UTC',
            'Status',
            'Archived',
            'Notes',
            'Confirmed',
            'Photo',
            ...book.fields.map((f) => f.name),
          ],
          ...all.map((x) => [
            x.id,
            x.from ?? '',
            x.until ?? '',
            x.label ?? '',
            String(!!x.archived),
            x.note ?? '',
            String(!!x.confirmed),
            x.photo ? '✓' : '',
            ...cells(book, x),
          ]),
        ]}
      />
      {all.map((x) => (
        <details key={x.id + x.from}>
          <summary>
            {x.archived ? t('Archived') : x.label} ·{' '}
            {cells(book, x).filter(Boolean).join(' · ')} ·{' '}
            {x.from ? new Date(x.from).toLocaleString() : '—'}
          </summary>
          <small>
            {x.id} · {x.from} → {x.until ?? t('Current')}
          </small>
          {x.note} {x.confirmed ? '✓' : ''}
          {[
            x.photo,
            ...book.fields
              .filter((f) => f.kind === 'Photo')
              .map((f) => x.values[f.id]),
          ].map(
            (src, i) =>
              src && <img key={i} width="180" src={src} alt={t('Photo')} />,
          )}
        </details>
      ))}
    </details>
  );
}
export function cells(book: Book, row: Entry) {
  return book.fields.map((f) =>
    f.kind === 'Photo' && row.values[f.id] ? '✓' : (row.values[f.id] ?? ''),
  );
}
