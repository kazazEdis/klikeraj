import {useEffect, useState} from 'react';
import {get, update} from 'idb-keyval';
import {useLocale} from '../locale';
import {TableExport} from '../TableExport';
import type {Ledger} from './ledger';

const types = ['Text', 'Number', 'Date', 'Time', 'Choice', 'Notes'] as const;
type Kind = (typeof types)[number];
type Field = {
  id: string;
  name: string;
  kind: Kind;
  required: boolean;
  options: string;
};
type Entry = {id: string; values: Record<string, string>};
type Book = {revision: number; fields: Field[]; entries: Entry[]};
function field(name = '', kind: Kind = 'Text', required = false): Field {
  return {id: crypto.randomUUID(), name, kind, required, options: ''};
}
function options(f: Field) {
  return [
    ...new Set(
      f.options
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];
}
export default function Custom({
  ledger,
  back,
}: {
  ledger: Ledger;
  back: () => void;
}) {
  const {t} = useLocale();
  const key = 'custom-ledger-' + ledger.id;
  const [book, set] = useState<Book>();
  const [fields, design] = useState<Field[]>();
  const [entry, edit] = useState<Entry>();
  const [error, fail] = useState('');
  const [query, search] = useState('');
  const [busy, wait] = useState(false);
  const storageError =
    'Could not save. Check browser storage or reopen the ledger for the latest changes.';
  useEffect(() => {
    get<Book>(key)
      .then((value) => {
        set(value ?? {revision: 0, fields: [], entries: []});
        if (!value) design([field()]);
      })
      .catch(() => fail(storageError));
  }, [key]);
  async function save(next: Book) {
    wait(true);
    const saved = {...next, revision: next.revision + 1};
    try {
      await update<Book>(key, (prev) => {
        if ((prev?.revision ?? 0) !== next.revision) throw Error();
        return saved;
      });
      set(saved);
      edit(undefined);
      design(undefined);
      fail('');
      search('');
    } catch {
      fail(storageError);
    } finally {
      wait(false);
    }
  }
  const used = (f: Field) => book?.entries.some((row) => row.values[f.id]);
  const visible =
    book?.entries.filter((row) =>
      Object.values(row.values).some((x) =>
        x.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    ) ?? [];
  return (
    <div className="loans">
      <button onClick={back}>← {t('Ledgers')}</button>
      <h1>{ledger.name}</h1>
      <p>
        {t(
          'Saved only in this browser. Export your entries before clearing browser data.',
        )}
      </p>
      {error && <p role="alert">{t(error)}</p>}
      {book && fields && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const names = fields.map((f) => f.name.trim().toLowerCase());
            if (
              names.includes('') ||
              new Set(names).size !== names.length ||
              fields.some(
                (f) =>
                  f.kind === 'Choice' &&
                  (!options(f).length ||
                    book.entries.some(
                      (x) =>
                        x.values[f.id] && !options(f).includes(x.values[f.id]),
                    )),
              )
            ) {
              fail(
                'Use unique field names and keep all choices already in use.',
              );
              return;
            }
            save({
              ...book,
              fields: fields.map((f) => ({...f, name: f.name.trim()})),
            });
          }}
        >
          <fieldset disabled={busy}>
            <legend>{t('Ledger fields')}</legend>
            {!book.fields.length && (
              <div className="loan-actions">
                <button
                  type="button"
                  onClick={() =>
                    design([
                      field(t('Date'), 'Date', true),
                      field(t('Driver'), 'Text', true),
                      field(t('Route')),
                      field(t('Passengers')),
                      field(t('Distance (km)'), 'Number'),
                      field(t('Cost (€)'), 'Number'),
                    ])
                  }
                >
                  {t('Use carpool example')}
                </button>
                <button type="button" onClick={() => design([field()])}>
                  {t('Start blank')}
                </button>
              </div>
            )}
            {fields.map((f, i) => {
              const change = (patch: Partial<Field>) =>
                design(fields.map((x) => (x === f ? {...f, ...patch} : x)));
              return (
                <div className="field-box" key={f.id}>
                  <label>
                    {t('Field name')} {i + 1}
                    <input
                      required
                      maxLength={70}
                      value={f.name}
                      onChange={(e) => change({name: e.target.value})}
                    />
                  </label>
                  <label>
                    {t('Type')}
                    <select
                      disabled={used(f)}
                      value={f.kind}
                      onChange={(e) => change({kind: e.target.value as Kind})}
                    >
                      {types.map((x) => (
                        <option key={x} value={x}>
                          {t(x)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {f.kind === 'Choice' && (
                    <label>
                      {t('Choices separated by commas')}
                      <input
                        required
                        value={f.options}
                        onChange={(e) => change({options: e.target.value})}
                      />
                    </label>
                  )}
                  <div className="loan-actions">
                    <label>
                      <input
                        type="checkbox"
                        checked={f.required}
                        onChange={(e) => change({required: e.target.checked})}
                      />{' '}
                      {t('Required')}
                    </label>
                    {i > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...fields];
                          next.splice(i, 1);
                          next.splice(i - 1, 0, f);
                          design(next);
                        }}
                      >
                        ↑ {t('Move up')}
                      </button>
                    )}
                    {!used(f) && fields.length > 1 && (
                      <button
                        type="button"
                        onClick={() => design(fields.filter((x) => x !== f))}
                      >
                        {t('Remove')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            <button type="button" onClick={() => design([...fields, field()])}>
              + {t('Add field')}
            </button>
            <button className="primary">{t('Save fields')}</button>
            {!!book.fields.length && (
              <button
                type="button"
                onClick={() => {
                  design(undefined);
                  fail('');
                }}
              >
                {t('Cancel')}
              </button>
            )}
          </fieldset>
        </form>
      )}
      {book &&
        !fields &&
        (entry ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const values = Object.fromEntries(
                book.fields.map((f) => [f.id, String(data.get(f.id)).trim()]),
              );
              if (
                !Object.values(values).some(Boolean) ||
                book.fields.some((f) => f.required && !values[f.id])
              ) {
                fail('Fill in the required fields and at least one value.');
                return;
              }
              const row = {...entry, values};
              save({
                ...book,
                entries: book.entries.some((x) => x.id === row.id)
                  ? book.entries.map((x) => (x.id === row.id ? row : x))
                  : [row, ...book.entries],
              });
            }}
          >
            <fieldset disabled={busy}>
              {book.fields.map((f) => {
                const props = {
                  name: f.id,
                  defaultValue: entry.values[f.id] ?? '',
                  required: f.required,
                };
                return (
                  <label key={f.id}>
                    {f.name}
                    {f.required ? ' *' : ''}
                    {f.kind === 'Choice' ? (
                      <select {...props}>
                        <option value="">—</option>
                        {options(f).map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    ) : f.kind === 'Notes' ? (
                      <textarea {...props} />
                    ) : (
                      <input
                        type={f.kind.toLowerCase()}
                        step={f.kind === 'Number' ? 'any' : undefined}
                        {...props}
                      />
                    )}
                  </label>
                );
              })}
              <button className="primary">{t('Save entry')}</button>
              <button
                type="button"
                onClick={() => {
                  edit(undefined);
                  fail('');
                }}
              >
                {t('Cancel')}
              </button>
            </fieldset>
          </form>
        ) : (
          <>
            <div className="loan-actions">
              <button
                className="primary"
                onClick={() => edit({id: crypto.randomUUID(), values: {}})}
              >
                + {t('New entry')}
              </button>
              <button onClick={() => design(book.fields)}>
                {t('Edit fields')}
              </button>
            </div>
            {!!book.entries.length && (
              <>
                <label>
                  {t('Search')}
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
                <p>
                  {visible.length} / {book.entries.length}
                </p>
                {!!visible.length && (
                  <TableExport
                    file="ledger.csv"
                    rows={[
                      ['ID', ...book.fields.map((f) => f.name)],
                      ...visible.map((row) => [
                        row.id,
                        ...book.fields.map((f) => row.values[f.id] ?? ''),
                      ]),
                    ]}
                  />
                )}
                {visible.map((row) => (
                  <article key={row.id}>
                    {book.fields.map(
                      (f) =>
                        row.values[f.id] && (
                          <div key={f.id}>
                            <small>{f.name}</small>
                            <div style={{whiteSpace: 'pre-wrap'}}>
                              {row.values[f.id]}
                            </div>
                          </div>
                        ),
                    )}
                    <div className="loan-actions">
                      <button disabled={busy} onClick={() => edit(row)}>
                        {t('Edit')}
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => {
                          if (confirm(t('Delete this entry permanently?')))
                            save({
                              ...book,
                              entries: book.entries.filter((x) => x !== row),
                            });
                        }}
                      >
                        {t('Delete')}
                      </button>
                    </div>
                  </article>
                ))}
              </>
            )}
          </>
        ))}
    </div>
  );
}
