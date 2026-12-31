import {useEffect, useRef, useState} from 'react';
import {useLocale} from './locale';
import {csv, download} from './model';

const clipboardEvents = new EventTarget();

type Rows = Parameters<typeof csv>[0];

export function spreadsheetText(rows: Rows) {
  return rows
    .map((row) =>
      row
        .map((value) => {
          if (typeof value !== 'string') return String(value ?? '');
          // Keep pasted notes in a single cell. Protect text that spreadsheets
          // could evaluate as a formula or convert to a rounded numeric ID.
          const cell = value.replace(/[\t\r\n]+/g, ' ');
          return /^\s*(?:[=+@'"-]|0\d|\d{16,}$)/.test(cell) ? "'" + cell : cell;
        })
        .join('\t'),
    )
    .join('\r\n');
}

export function TableExport({
  rows,
  file,
  label = 'Download CSV',
  title,
}: {
  rows: Rows;
  file: string;
  label?: string;
  title?: string;
}) {
  const {t} = useLocale();
  const [state, setState] = useState<'idle' | 'copying' | 'copied' | 'manual'>(
    'idle',
  );
  const manual = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (state !== 'copied' && state !== 'manual') return;
    const reset = () => setState('idle');
    clipboardEvents.addEventListener('copied', reset);
    return () => clipboardEvents.removeEventListener('copied', reset);
  }, [state]);
  useEffect(() => {
    if (state === 'manual') {
      manual.current?.focus();
      manual.current?.select();
    }
    if (state !== 'copied') return;
    const timer = setTimeout(() => setState('idle'), 5500);
    return () => clearTimeout(timer);
  }, [state]);
  async function copy() {
    setState('copying');
    try {
      await navigator.clipboard.writeText(spreadsheetText(rows));
      clipboardEvents.dispatchEvent(new Event('copied'));
      setState('copied');
    } catch {
      setState('manual');
    }
  }
  return (
    <div className="table-export" role="group" aria-label={t(title ?? label)}>
      {title && <strong>{t(title)}</strong>}
      <div>
        <button
          type="button"
          className="primary"
          disabled={state === 'copying'}
          onClick={copy}
        >
          {t('Copy to Spreadsheet')}
        </button>
        <button
          type="button"
          onClick={() => download(file, csv(rows), 'text/csv')}
        >
          {t(label)}
        </button>
      </div>
      {state === 'copied' && (
        <small role="status">
          {t(
            'Copied to clipboard. Select a cell in Excel or Google Sheets and paste with Ctrl+V (⌘V on Mac).',
          )}
        </small>
      )}
      {state === 'manual' && (
        <label>
          <span role="alert">
            {t(
              'Automatic copy was blocked. Copy the selected text, then paste it into your spreadsheet.',
            )}
          </span>
          <textarea
            ref={manual}
            readOnly
            rows={4}
            value={spreadsheetText(rows)}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      )}
    </div>
  );
}
