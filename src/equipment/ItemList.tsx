import {ModelReview, useModelOptions} from './ModelReview';
import {reviewModels, modelKey} from './models';
import {useMemo, useState} from 'react';
import {useLocale} from '../locale';
import type {Tool} from './register';
import type {Actions} from './Transactions';

export function draftItems(existing: Tool[], names: string[]) {
  const used = new Set(existing.map((item) => item.tag));
  let n = 1;
  return names.map((model) => {
    let tag: string;
    do {
      tag = String(n++).padStart(2, '0');
    } while (used.has(tag));
    return {tag, model, serial: '', hold: false};
  });
}

export function ItemList({data, commit, run}: Actions) {
  const {t} = useLocale();
  const [names, setNames] = useState('');
  const [site, setSite] = useState('');
  const [rows, setRows] = useState<Tool[]>([]);
  const {id, options} = useModelOptions(data.tools);
  const models = useMemo(
    () => reviewModels(data.tools, rows),
    [data.tools, rows],
  );
  const lines = names
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const used = new Set(data.tools.map((item) => item.tag.toUpperCase()));
  const duplicate = rows.map((row) => {
    const tag = row.tag.trim().toUpperCase();
    if (used.has(tag)) return true;
    used.add(tag);
    return false;
  });
  const invalid = rows.some(
    (row, i) =>
      duplicate[i] ||
      !row.tag.trim() ||
      !row.model.trim() ||
      row.model.length > 100,
  );
  const review = rows.length > 0;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!review) {
          setRows(draftItems(data.tools, lines));
          return;
        }
        if (invalid) return;
        const items = rows.map((row, i) => ({
          ...row,
          tag: row.tag.trim(),
          model: models.names[i],
          serial: row.serial.trim(),
          site: site.trim(),
        }));
        run(() =>
          commit({...data, tools: [...data.tools, ...items], dirty: true}),
        );
      }}
    >
      {!review && (
        <label>
          {t('Item names')}
          <textarea
            required
            rows={6}
            value={names}
            placeholder={t('Book\nCamera\nTripod')}
            onChange={(e) => setNames(e.target.value)}
          />
          <small>
            {t('Type or paste one name per line. Repeat a name for each copy.')}
          </small>
        </label>
      )}
      <label>
        {t('Location for all items')}
        <input
          maxLength={100}
          value={site}
          placeholder={t('Optional')}
          onChange={(e) => setSite(e.target.value)}
        />
      </label>
      {review && (
        <small>
          {t(
            'Check the suggested tags before saving. Serial numbers are optional.',
          )}
        </small>
      )}
      {options}
      {rows.map((row, i) => (
        <div
          className="draft-item"
          key={i}
          role="group"
          aria-label={String(i + 1)}
        >
          {(['model', 'tag', 'serial'] as const).map((field) => (
            <label key={field}>
              {t(
                {
                  model: 'Name or model',
                  tag: 'Item tag',
                  serial: 'Serial number',
                }[field],
              )}
              <input
                list={field === 'model' ? id : undefined}
                required={field !== 'serial'}
                maxLength={field === 'tag' ? 40 : 100}
                value={row[field]}
                aria-invalid={
                  field === 'tag'
                    ? duplicate[i] || !row.tag.trim()
                    : field === 'model' &&
                      (!row.model.trim() || row.model.length > 100)
                }
                onChange={(e) =>
                  setRows(
                    rows.map((item, j) =>
                      j === i ? {...item, [field]: e.target.value} : item,
                    ),
                  )
                }
              />
            </label>
          ))}
          {models.names[i] && models.names[i] !== row.model && (
            <small>
              {t('Saved spelling')} · {models.names[i]}
            </small>
          )}
          {duplicate[i] && (
            <small role="alert">{t('This tag is already in use.')}</small>
          )}
          {row.model.length > 100 && (
            <small role="alert">
              {t('Use at most 100 characters for the name.')}
            </small>
          )}
          <button
            type="button"
            onClick={() => {
              setRows(rows.filter((_, j) => j !== i));
              if (rows.length === 1) setNames('');
            }}
          >
            {t('Remove')}
          </button>
        </div>
      ))}
      {review && (
        <button
          type="button"
          onClick={() =>
            setRows([...rows, ...draftItems([...data.tools, ...rows], [''])])
          }
        >
          {t('Add another row')}
        </button>
      )}
      <ModelReview
        added={models.added}
        replace={(from, to) =>
          setRows(
            rows.map((row) =>
              modelKey(row.model) === modelKey(from)
                ? {...row, model: to}
                : row,
            ),
          )
        }
      />
      <button className="primary" disabled={review ? invalid : !lines.length}>
        {t(review ? 'Save items' : 'Review items')} (
        {review ? rows.length : lines.length})
      </button>
    </form>
  );
}
