import {useEffect, useState} from 'react';
import {get, update} from 'idb-keyval';
import {useLocale} from '../locale';
import {TableExport} from '../TableExport';
import {download, localDay} from '../model';
import {keepStorage} from '../persist';
import type {Ledger} from './ledger';
import {bookKey, pack} from './backup';

import {
  types,
  field,
  destinations,
  passcode,
  preset,
  revise,
  validStages,
  type Book,
  type Field,
  type Kind,
  type Entry,
  type Stage,
} from './workflow';
import {Designer, History, Password, Photo, cells} from './WorkflowControls';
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
  const key = bookKey(ledger.id);
  const [book, set] = useState<Book>();
  const [fields, design] = useState<Field[]>();
  const [entry, edit] = useState<Entry>();
  const [error, fail] = useState('');
  const [query, search] = useState('');
  const [draft, configure] = useState<Stage[]>([]);
  const [target, select] = useState('');
  const [filter, filterBy] = useState('');
  const [measure, sumBy] = useState('');
  const salt = book?.salt ?? key;
  const stages = book?.stages ?? [];
  const selected = stages.find((x) => x.id === target);
  const [archiving, archive] = useState('');
  const [busy, wait] = useState(false);
  const storageError =
    'Could not save. Check browser storage or reopen the ledger for the latest changes.';
  useEffect(() => {
    get<Book>(key)
      .then((value) => {
        set(value ?? {revision: 0, fields: [], entries: []});
        if (!value) {
          const initial = preset(ledger.template ?? 'Custom', t);
          design(initial.fields);
          configure(initial.stages);
        }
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
      keepStorage();
      archive('');
      edit(undefined);
      design(undefined);
      fail('');
      search('');
      filterBy('');
      sumBy('');
    } catch {
      fail(storageError);
    } finally {
      wait(false);
    }
  }
  const used = (f: Field) =>
    book &&
    [...book.entries, ...(book.history ?? [])].some((row) => row.values[f.id]);
  const visible =
    book?.entries.filter(
      (row) =>
        !row.archived &&
        (!filter || filter === row.stage) &&
        cells(book, row).some((x) =>
          x.toLowerCase().includes(query.trim().toLowerCase()),
        ),
    ) ?? [];
  return (
    <div className="loans">
      <button onClick={back}>← {t('Ledgers')}</button>
      <h1>{ledger.name}</h1>
      <p>
        {t(
          'Saved only in this browser. Download a full backup before clearing browser data.',
        )}
      </p>
      {error && <p role="alert">{t(error)}</p>}
      {book && fields && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!validStages(draft, book.entries)) {
              fail(
                'Use unique status names and connect every step to the first status.',
              );
              return;
            }
            const data = new FormData(e.currentTarget);
            const guard = data.has('password')
              ? await passcode(String(data.get('password')), salt)
              : undefined;
            if (book.guard && book.guard !== guard) {
              fail('Incorrect manager password.');
              window.scrollTo(0, 0);
              return;
            }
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
              guard,
              stages: draft.map((s) => ({...s, name: s.name.trim()})),
              fields: fields.map((f) => ({...f, name: f.name.trim()})),
            });
          }}
        >
          <fieldset disabled={busy}>
            <legend>{t('Ledger fields')}</legend>
            {!book.fields.length && draft.length > 0 && (
              <button className="primary">{t('Save fields')}</button>
            )}
            <Designer stages={draft} set={configure} book={book} />
            <h2>{t('Ledger fields')}</h2>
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
            onSubmit={async (e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              if (data.has('invalidPhoto')) {
                fail('Check the selected photo.');
                return;
              }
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
              const authorized =
                !!book.guard &&
                (await passcode(String(data.get('password')), salt)) ===
                  book.guard;
              if (selected?.restricted && !authorized) {
                fail('Incorrect manager password.');
                window.scrollTo(0, 0);
                return;
              }
              try {
                await save(
                  revise(
                    book,
                    {
                      id: entry.id,
                      values,
                      stage: selected?.id,
                      note: String(data.get('note') ?? '').trim(),
                      photo: String(data.get('proof') ?? ''),
                      confirmed: data.has('confirmed'),
                    },
                    authorized,
                  ),
                );
              } catch {
                fail('Check the status and required evidence.');
              }
            }}
          >
            <fieldset disabled={busy}>
              {!!stages.length && (
                <label>
                  {t('Status')}
                  <select
                    value={target}
                    onChange={(e) => select(e.target.value)}
                  >
                    {destinations(stages, entry).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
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
                    {f.kind === 'Photo' ? (
                      <Photo
                        name={f.id}
                        required={f.required}
                        value={entry.values[f.id]}
                      />
                    ) : f.kind === 'Choice' ? (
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
                        type={
                          f.kind === 'Currency'
                            ? 'number'
                            : ['Person', 'Location'].includes(f.kind)
                              ? 'text'
                              : f.kind.toLowerCase()
                        }
                        step={
                          f.kind === 'Number'
                            ? 'any'
                            : f.kind === 'Currency'
                              ? '0.01'
                              : undefined
                        }
                        {...props}
                      />
                    )}
                  </label>
                );
              })}
              {selected && (
                <div key={selected.id} className="field-box">
                  <label>
                    {t('Notes')}
                    {selected.note ? ' *' : ''}
                    <textarea required={selected.note} name="note" />
                  </label>
                  {selected.photo && (
                    <label>
                      {t('Photo')} *<Photo name="proof" required />
                    </label>
                  )}
                  {selected.confirm && (
                    <label>
                      <input type="checkbox" required name="confirmed" />{' '}
                      {t('Confirmation')} · {selected.name}
                    </label>
                  )}
                  {selected.restricted && <Password />}
                </div>
              )}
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
                onClick={() => {
                  select(stages[0]?.id ?? '');
                  edit({id: crypto.randomUUID(), values: {}});
                }}
              >
                + {t('New entry')}
              </button>
              <button
                onClick={() => {
                  configure(stages);
                  design(book.fields);
                }}
              >
                {t('Edit fields')}
              </button>
              <button
                onClick={() =>
                  download(
                    'ledger-' +
                      ledger.name.replace(/[^\p{L}\p{N}]+/gu, '-') +
                      '-' +
                      localDay() +
                      '.json',
                    pack(ledger, book),
                  )
                }
              >
                {t('Download full backup')}
              </button>
            </div>
            <small>
              {t(
                'A full backup keeps fields, steps, history and photos in readable form. Store it privately. Restore it from the ledger list.',
              )}
            </small>
            {!!book.entries.length && (
              <>
                <History book={book} />
                {!!stages.length && (
                  <label>
                    {t('Status')}
                    <select
                      value={filter}
                      onChange={(e) => filterBy(e.target.value)}
                    >
                      <option value="">{t('All')}</option>
                      {stages.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} (
                          {
                            book.entries.filter(
                              (x) => !x.archived && x.stage === s.id,
                            ).length
                          }
                          )
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {book.fields.some((f) =>
                  ['Currency', 'Number'].includes(f.kind),
                ) && (
                  <label>
                    {t('Total')}
                    <select
                      value={measure}
                      onChange={(e) => sumBy(e.target.value)}
                    >
                      <option value="">—</option>
                      {book.fields
                        .filter((f) => ['Currency', 'Number'].includes(f.kind))
                        .map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                    </select>
                    {measure && (
                      <strong>
                        {book.fields.find((f) => f.id === measure)?.kind ===
                        'Currency'
                          ? (
                              visible.reduce(
                                (a, x) =>
                                  a +
                                  Math.round(
                                    Number(x.values[measure] || 0) * 100,
                                  ),
                                0,
                              ) / 100
                            ).toFixed(2)
                          : visible.reduce(
                              (a, x) => a + Number(x.values[measure] || 0),
                              0,
                            )}
                      </strong>
                    )}
                  </label>
                )}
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
                      [
                        'ID',
                        'Status',
                        'From UTC',
                        ...book.fields.map((f) => f.name),
                      ],
                      ...visible.map((row) => [
                        row.id,
                        row.label ?? '',
                        row.from ?? '',
                        ...cells(book, row),
                      ]),
                    ]}
                  />
                )}
                {visible.map((row) => (
                  <article key={row.id}>
                    <b>{stages.find((s) => s.id === row.stage)?.name}</b>
                    {row.note}
                    {row.photo && (
                      <img src={row.photo} width="160" alt={t('Photo')} />
                    )}
                    {book.fields.map(
                      (f) =>
                        row.values[f.id] && (
                          <div key={f.id}>
                            <small>{f.name}</small>
                            <div style={{whiteSpace: 'pre-wrap'}}>
                              {f.kind === 'Photo' ? (
                                <img
                                  width="160"
                                  src={row.values[f.id]}
                                  alt={f.name}
                                />
                              ) : (
                                row.values[f.id]
                              )}
                            </div>
                          </div>
                        ),
                    )}
                    <div className="loan-actions">
                      <button
                        disabled={busy}
                        onClick={() => {
                          select(row.stage ?? stages[0]?.id ?? '');
                          edit(row);
                        }}
                      >
                        {t('Edit')}
                      </button>
                      <button disabled={busy} onClick={() => archive(row.id)}>
                        {t('Archive')}
                      </button>
                    </div>
                    {archiving === row.id && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const data = new FormData(e.currentTarget);
                          const authorized =
                            !!book.guard &&
                            (await passcode(
                              String(data.get('password')),
                              salt,
                            )) === book.guard;
                          if (book.guard && !authorized) {
                            fail('Incorrect manager password.');
                            window.scrollTo(0, 0);
                            return;
                          }
                          save(
                            revise(book, {...row, archived: true}, authorized),
                          );
                        }}
                      >
                        <p>{t('Archive this entry? History will be kept.')}</p>
                        {book.guard && <Password />}
                        <div className="loan-actions">
                          <button disabled={busy} className="primary">
                            {t('Archive')}
                          </button>
                          <button type="button" onClick={() => archive('')}>
                            {t('Cancel')}
                          </button>
                        </div>
                      </form>
                    )}
                  </article>
                ))}
              </>
            )}
          </>
        ))}
    </div>
  );
}
