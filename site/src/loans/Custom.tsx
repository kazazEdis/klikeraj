import {useEffect, useState} from 'react';
import {change as store, onSave, read} from '../records';
import {useLocale} from '../locale';
import Icon from '../Icon';
import {TableExport} from '../TableExport';
import {localDay} from '../model';
import {keepStorage} from '../persist';
import {Handle, reorder} from '../Sortable';
import {useUnsaved} from '../unsaved';
import {chronological, formatAmount, suggestions, summarize} from './entries';
import type {Ledger} from './ledger';
import {bookKey} from './backup';
import Manage from './Manage';
import {DriveClashes, DriveStatus} from '../sync/DriveStatus';
import {useDrive} from '../sync/session';
import {withdraw} from '../sync/merge';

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
  reserved,
  renamed,
}: {
  ledger: Ledger;
  back: () => void;
  reserved: string[];
  renamed: (name: string) => void;
}) {
  const {t, lang} = useLocale();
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
  const [steps, showSteps] = useState(false);
  // The entry moved by the last one-tap step, for undo.
  const [previous, keep] = useState<{id: string; label: string}>();
  const drive = useDrive();
  const unsaved = useUnsaved(!!entry || !!fields, t('Discard what you typed?'));
  const salt = book?.salt ?? key;
  const stages = book?.stages ?? [];
  const selected = stages.find((x) => x.id === target);
  const [archiving, archive] = useState('');
  const [busy, wait] = useState(false);
  const storageError =
    'Could not save. Check browser storage or reopen the ledger for the latest changes.';
  useEffect(() => {
    read<Book>(key)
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
  // Show what sync brought in. A design being edited keeps its old revision,
  // so saving it over newer changes is refused.
  useEffect(() => {
    if (fields) return;
    let live = true;
    const stop = onSave((saved) => {
      if (saved !== key) return;
      void read<Book>(key).then((value) => {
        if (live && value)
          set((old) => (old && old.revision >= value.revision ? old : value));
      });
    });
    return () => {
      live = false;
      stop();
    };
  }, [key, !!fields]);
  async function save(next: Book, stay = false) {
    wait(true);
    keep(undefined);
    const saved = {...next, revision: next.revision + 1};
    try {
      await store<Book>(key, (prev) => {
        if ((prev?.revision ?? 0) !== next.revision) throw Error();
        return saved;
      });
      set(saved);
      keepStorage();
      archive('');
      edit(undefined);
      design(undefined);
      fail('');
      if (!stay) {
        search('');
        filterBy('');
      }
      return true;
    } catch {
      fail(storageError);
      return false;
    } finally {
      wait(false);
    }
  }
  function change(row: Entry, step?: Stage) {
    select(step?.id ?? row.stage ?? stages[0]?.id ?? '');
    edit(row);
  }
  async function advance(row: Entry, step: Stage) {
    if (!book) return;
    // Steps that need evidence or approval still go through the form.
    if (step.note || step.photo || step.confirm || step.restricted) {
      change(row, step);
      window.scrollTo(0, 0);
      return;
    }
    const {id, values} = row;
    if (await save(revise(book, {id, values, stage: step.id}), true))
      keep({id, label: step.name});
  }
  const used = (f: Field) =>
    book &&
    [...book.entries, ...(book.history ?? [])].some((row) => row.values[f.id]);
  const total = book?.entries.filter((x) => !x.archived).length ?? 0;
  const visible = book
    ? chronological(book).filter(
        (row) =>
          !row.archived &&
          (!filter || filter === row.stage) &&
          cells(book, row).some((x) =>
            x.toLowerCase().includes(query.trim().toLowerCase()),
          ),
      )
    : [];
  const numeric =
    book?.fields.filter((f) => ['Currency', 'Number'].includes(f.kind)) ?? [];
  const summed =
    numeric.find((f) => f.id === measure) ??
    numeric.find((f) => f.kind === 'Currency');
  const sum = summed
    ? visible.reduce(
        (a, x) => a + Math.round(Number(x.values[summed.id] || 0) * 100),
        0,
      ) / 100
    : 0;
  const firstDate = book?.fields.find((f) => f.kind === 'Date')?.id;
  return (
    <div className="loans">
      <button onClick={back}>← {t('Ledgers')}</button>
      <h1>{ledger.name}</h1>
      {drive.account ? (
        <DriveStatus />
      ) : (
        <p>
          {t(
            'Saved only in this browser. Download a full backup before clearing browser data.',
          )}
        </p>
      )}
      {book && !fields && !entry && (
        <DriveClashes ledger={ledger.id} {...{book, save, busy}} />
      )}
      {error && <p role="alert">{t(error)}</p>}
      {book && fields && (
        <form
          onChange={unsaved.mark}
          onSubmit={async (e) => {
            e.preventDefault();
            if (!validStages(draft, book.entries)) {
              showSteps(true);
              fail(
                'Use unique status names and connect every step to the first status.',
              );
              window.scrollTo(0, 0);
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
              window.scrollTo(0, 0);
              return;
            }
            save({
              ...book,
              designed: Date.now(),
              guard,
              stages: draft.map((s) => ({...s, name: s.name.trim()})),
              fields: fields.map((f) => ({...f, name: f.name.trim()})),
            });
          }}
        >
          <fieldset disabled={busy}>
            <legend>{t('Ledger fields')}</legend>
            <div className="sort-list">
              {fields.map((f, i) => {
                const change = (patch: Partial<Field>) =>
                  design(fields.map((x) => (x === f ? {...f, ...patch} : x)));
                return (
                  <div className="field-box" key={f.id} data-sort={f.id}>
                    <div className="field-row">
                      {fields.length > 1 && (
                        <Handle
                          name={f.name || t('Field name') + ' ' + (i + 1)}
                          move={(from, to) => {
                            unsaved.mark();
                            design(
                              reorder(
                                fields,
                                fields.findIndex((x) => x.id === from),
                                fields.findIndex((x) => x.id === to),
                              ),
                            );
                          }}
                        />
                      )}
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
                          onChange={(e) =>
                            change({kind: e.target.value as Kind})
                          }
                        >
                          {types.map((x) => (
                            <option key={x} value={x}>
                              {t(x)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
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
                    <div className="field-tools">
                      <label>
                        <input
                          type="checkbox"
                          checked={f.required}
                          onChange={(e) => change({required: e.target.checked})}
                        />{' '}
                        {t('Required')}
                      </label>
                      {!used(f) && fields.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            unsaved.mark();
                            design(fields.filter((x) => x !== f));
                          }}
                        >
                          {t('Remove')}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <button type="button" onClick={() => design([...fields, field()])}>
              + {t('Add field')}
            </button>
            <details
              open={steps}
              onToggle={(e) => {
                if (e.target === e.currentTarget)
                  showSteps(e.currentTarget.open);
              }}
              // A browser cannot point at an invalid field in a closed section.
              onInvalidCapture={() => showSteps(true)}
            >
              <summary>
                {t('Steps and rules')}
                {!!draft.length && ' · ' + draft.map((s) => s.name).join(' → ')}
              </summary>
              <Designer
                stages={draft}
                set={(next) => {
                  unsaved.mark();
                  configure(next);
                }}
                book={book}
              />
            </details>
            {book.guard && <Password />}
            <button className="primary">{t('Save fields')}</button>
            {!!book.fields.length && (
              <button
                type="button"
                onClick={() => {
                  if (!unsaved.confirmLeave()) return;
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
            onChange={unsaved.mark}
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
                const known = suggestions(book, f);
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
                      <>
                        <input
                          list={known.length ? 'known-' + f.id : undefined}
                          autoComplete={known.length ? 'off' : undefined}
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
                        {!!known.length && (
                          <datalist id={'known-' + f.id}>
                            {known.map((x) => (
                              <option key={x} value={x} />
                            ))}
                          </datalist>
                        )}
                      </>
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
                  if (!unsaved.confirmLeave()) return;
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
                  edit({
                    id: crypto.randomUUID(),
                    values: firstDate ? {[firstDate]: localDay()} : {},
                  });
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
            </div>
            {previous && (
              <p role="status" className="row step-done">
                {t('Moved to')} {previous.label}
                <button
                  disabled={busy}
                  onClick={() =>
                    void save(withdraw(book, previous.id), true)
                  }
                >
                  <Icon name="undo" size={17} /> {t('Undo')}
                </button>
              </p>
            )}
            {!book.entries.length && (
              <p className="ledger-hint">
                {t(
                  'No entries yet. Choose New entry to add the first one. Edit fields changes what each entry records.',
                )}
              </p>
            )}
            {!!book.entries.length && (
              <>
                <div className="row ledger-total">
                  <span>
                    {t('Entries')} ·{' '}
                    {visible.length === total
                      ? total
                      : visible.length + ' / ' + total}
                  </span>
                  {summed && (
                    <span>
                      {t('Total')}{' '}
                      <strong>
                        {summed.kind === 'Currency'
                          ? formatAmount(summed, sum, lang)
                          : sum.toLocaleString(lang)}
                      </strong>
                    </span>
                  )}
                </div>
                <details className="ledger-tools">
                  <summary>{t('Filter and export')}</summary>
                  <label>
                    {t('Search')}
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                  </label>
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
                  {numeric.length > (summed ? 1 : 0) && (
                    <label>
                      {t('Total')}
                      <select
                        value={summed?.id ?? ''}
                        onChange={(e) => sumBy(e.target.value)}
                      >
                        {!summed && <option value="">—</option>}
                        {numeric.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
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
                  <History book={book} />
                </details>
                {!visible.length && total > 0 && (
                  <p>{t('No matching entries.')}</p>
                )}
                <div className="entries">
                  {visible.map((row) => {
                    const {title, amount, meta} = summarize(book, row, lang);
                    const step = stages.length
                      ? destinations(stages, row).find(
                          (s) => s.id !== row.stage,
                        )
                      : undefined;
                    return (
                      <article key={row.id} className="entry">
                        <details>
                          <summary>
                            <b>{title}</b>
                            <small>{meta}</small>
                            {amount && <span className="amount">{amount}</span>}
                          </summary>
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
                            <button disabled={busy} onClick={() => change(row)}>
                              {t('Edit')}
                            </button>
                            <button
                              disabled={busy}
                              onClick={() => archive(row.id)}
                            >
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
                                  revise(
                                    book,
                                    {...row, archived: true},
                                    authorized,
                                  ),
                                );
                              }}
                            >
                              <p>
                                {t('Archive this entry? History will be kept.')}
                              </p>
                              {book.guard && <Password />}
                              <div className="loan-actions">
                                <button disabled={busy} className="primary">
                                  {t('Archive')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => archive('')}
                                >
                                  {t('Cancel')}
                                </button>
                              </div>
                            </form>
                          )}
                        </details>
                        {step && (
                          <button
                            className="entry-step"
                            disabled={busy}
                            aria-label={
                              title + ': ' + t('move to') + ' ' + step.name
                            }
                            onClick={() => void advance(row, step)}
                          >
                            → {step.name}
                          </button>
                        )}
                      </article>
                    );
                  })}
                </div>
              </>
            )}
            <Manage {...{ledger, book, reserved, renamed}} removed={back} />
          </>
        ))}
    </div>
  );
}
