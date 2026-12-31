import {useState} from 'react';
import {useLocale} from '../locale';
import {download, localDay} from '../model';
import {TableExport} from '../TableExport';
import {Scanner} from './Field';
import {openLoans, type State} from './register';
import {snapshot, metrics, low, countRows, reminders} from './analytics';
import {inventoryId} from './inventories';

export function Insights({data}: {data: State}) {
  const {t, lang} = useLocale();
  const [date, asOf] = useState('');
  const current = snapshot(data, date);
  const m = metrics(
    current,
    date || localDay(),
    date
      ? Math.min(Date.now(), Date.parse(date + 'T23:59:59.999'))
      : Date.now(),
  );
  const euro = (n: number) =>
    n.toLocaleString(lang, {style: 'currency', currency: 'EUR'});
  const pct = (n: number | null) => (n === null ? '—' : n + '%');
  const open = openLoans(current);
  const sites = [...new Set(m.active.map((x) => x.site || ''))];
  const [person, pick] = useState('');
  const people = [...new Set(current.loans.map((l) => l.worker))];
  const totals = [
    ['Purchase value', euro(m.purchase)],
    ['Estimated book value', m.valued ? euro(m.net) : '—'],
    ['Latest repair costs', euro(m.repair)],
    ['Utilization over 30 days', pct(m.utilization)],
    ['Overdue', m.overdue.length + ' / ' + m.out + ' · ' + pct(m.overdueRate)],
    ['Average days on loan', m.avgDays ?? '—'],
    ['Damaged returns', m.damaged + ' / ' + m.returns],
    ['Low stock', m.active.filter(low).length],
  ];
  return (
    <>
      <label>
        {t('As of date')}
        <input
          type="date"
          max={localDay()}
          value={date}
          onChange={(e) => {
            asOf(e.target.value);
            pick('');
          }}
        />
      </label>
      <div className="asset-metrics">
        {totals.map(([key, value]) => (
          <div key={key}>
            <small>{t(String(key))}</small>
            <b>{value}</b>
          </div>
        ))}
      </div>
      <small>
        {t('Priced items')} · {m.priced}/{m.active.length} ·{' '}
        {t('Depreciation coverage')} {m.valued}/{m.active.length}
      </small>
      <small>
        {t(
          'Straight-line estimate from purchase date and useful life. Retired items are excluded from values. Loan averages use completed returns.',
        )}
      </small>
      <h3>{t('Availability by location')}</h3>
      {sites.map((site) => {
        const items = m.active.filter(
          (x) => (x.site || '') === site && !x.asset?.quantity,
        );
        return (
          <div key={site}>
            {site || t('No location')} ·{' '}
            {items.filter((x) => !x.hold && !open.has(x.tag)).length}/
            {items.length} {t('Available')}
          </div>
        );
      })}
      <h3>{t('Data quality')}</h3>
      <small>
        {t('Duplicate serials')} · {m.duplicates.join(', ') || '0'} ·{' '}
        {t('No serial number')} · {m.active.filter((x) => !x.serial).length}
      </small>
      <TableExport
        file="costs-by-model.csv"
        title="Costs by model"
        rows={m.models}
      />
      <TableExport
        file="inventory-snapshot.csv"
        title="Inventory snapshot"
        rows={[
          [
            'Register',
            'As of',
            'Tag',
            'Model',
            'Manufacturer',
            'Category',
            'Subcategory',
            'Location',
            'Serial',
            'Holder',
            'Status',
            'Price EUR',
            'Quantity',
            'Warranty',
            'Supplier',
            'Kit',
            'Model ID',
            'Category ID',
            'Location ID',
            'Version ID',
          ],
          ...current.tools.map((x) => [
            data.link?.id || inventoryId || 'main',
            date || localDay(),
            x.tag,
            x.model,
            x.asset?.manufacturer,
            x.category,
            x.asset?.subcategory,
            x.site,
            x.serial,
            open.get(x.tag)?.worker,
            x.reason ||
              (x.hold ? 'On hold' : open.has(x.tag) ? 'Out' : 'Available'),
            x.asset?.price,
            x.asset?.quantity,
            x.asset?.warranty,
            x.asset?.supplier,
            x.asset?.kit,
            x.asset?.modelId,
            x.asset?.categoryId,
            x.asset?.locationId,
            current.rows?.find((v) => v.tag === x.tag && !v.until)?.id,
          ]),
        ]}
      />
      {!!people.length && (
        <>
          <label>
            {t('Borrower statement')}
            <select value={person} onChange={(e) => pick(e.target.value)}>
              <option value="">—</option>
              {people.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          {person && (
            <>
              <div className="report">
                <h3>
                  {person} · {date || localDay()}
                </h3>
                {current.loans
                  .filter((l) => l.worker === person)
                  .map((l) => (
                    <p key={l.tag + l.out.time}>
                      #{l.tag} ·{' '}
                      {current.tools.find((x) => x.tag === l.tag)?.model} ·{' '}
                      {l.out.time.slice(0, 10)} →{' '}
                      {l.back?.time.slice(0, 10) ?? t('Still out')} ·{' '}
                      {l.out.expected}{' '}
                      {l.back?.condition && t(l.back.condition)}
                    </p>
                  ))}
              </div>
              <button onClick={() => window.print()}>
                {t('Print / Save PDF')}
              </button>
            </>
          )}
        </>
      )}
      {!date && (
        <button
          onClick={() =>
            download('inventory.ics', reminders(data), 'text/calendar')
          }
        >
          {t('Download calendar reminders')}
        </button>
      )}
    </>
  );
}

export function Stocktake({data}: {data: State}) {
  const {t} = useLocale();
  const [site, choose] = useState('');
  const [seen, set] = useState(new Set<string>());
  const [scan, start] = useState(false);
  const [notice, notify] = useState('');
  function mark(tag: string) {
    const key = tag.trim().toUpperCase();
    if (!key) return false;
    notify((seen.has(key) ? t('Already counted') : t('Counted')) + ' · ' + key);
    set(new Set(seen).add(key));
    start(false);
    return true;
  }
  const rows = countRows(data, site, seen);
  return (
    <>
      <small>
        {t(
          'Scan or enter tags. This count does not change loans. Export before closing.',
        )}
      </small>
      <select
        aria-label={t('Location')}
        value={site}
        disabled={!!seen.size}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="">{t('All locations')}</option>
        {[...new Set(data.tools.map((x) => x.site).filter(Boolean))].map(
          (s) => (
            <option key={s}>{s}</option>
          ),
        )}
      </select>
      {scan ? (
        <Scanner data={data} select={mark} />
      ) : (
        <>
          <button onClick={() => start(true)}>{t('Scan QR')}</button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              mark(String(new FormData(e.currentTarget).get('tag')));
              e.currentTarget.reset();
            }}
          >
            <label>
              {t('Item tag')}
              <input name="tag" required maxLength={40} />
            </label>
            <button className="primary">{t('Count item')}</button>
          </form>
        </>
      )}
      <small role="status">{notice}</small>
      <b>
        {t('Counted')} · {seen.size} / {t('Not found')} ·{' '}
        {rows.filter((r) => r[3] === 'Not found').length}
      </b>
      <TableExport
        file="stocktake.csv"
        rows={[
          [
            'Tag',
            'Model',
            'Location',
            'Result',
            'Borrower',
            'Recorded quantity',
          ],
          ...rows,
        ]}
      />
      {rows.map((r) => (
        <small key={r[0]}>
          #{r[0]} · {r[1]} · {t(r[3])} {r[4]}
        </small>
      ))}
    </>
  );
}
