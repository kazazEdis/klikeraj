import {metrics} from './analytics';
import {useState} from 'react';
import {useLocale} from '../locale';
import {localDay} from '../model';
import {openLoans, type State} from './register';

export function Overview({
  data,
  select,
}: {
  data: State;
  select: (tag: string) => void;
}) {
  const {lang, t} = useLocale();
  const [view, setView] = useState('Recent handoffs');
  const now = Date.now();
  const open = openLoans(data);
  const today = localDay(now);
  const overdue = [...open.values()].filter(
    (l) => l.out.expected && l.out.expected < today,
  );
  const summary = metrics(data, today, now);
  const counts = new Map<string, number>();
  const custody = new Map<string, number>();

  for (const loan of data.loans) {
    counts.set(loan.tag, (counts.get(loan.tag) ?? 0) + 1);
    if (!loan.back)
      custody.set(loan.worker, (custody.get(loan.worker) ?? 0) + 1);
  }
  const popular = [...counts].sort((a, b) => b[1] - a[1]);
  const models = new Map(data.tools.map((x) => [x.tag, x.model]));
  const history = (data.rows ?? [])
    .filter((r) => r.event === 'Issue' || r.event === 'Return')
    .sort((a, b) => b.from.localeCompare(a.from));
  return (
    <details className="overview">
      <summary>
        {t('Overview')} ·{' '}
        <span className={overdue.length ? 'danger' : ''}>
          {t('Overdue')} {overdue.length}
        </span>{' '}
        ·{' '}
        {new Intl.NumberFormat(lang, {
          style: 'currency',
          currency: 'EUR',
        }).format(summary.purchase)}
      </summary>
      <p>
        {t('Recorded value')} · {summary.priced}/{summary.active.length}{' '}
        {t('All items').toLowerCase()} · {t('Utilization over 30 days')}{' '}
        {summary.utilization === null ? '—' : summary.utilization + '%'}
      </p>
      {overdue.map((l) => (
        <button className="danger" key={l.tag} onClick={() => select(l.tag)}>
          #{l.tag} · {l.worker} · {l.out.expected}
        </button>
      ))}
      <div className="overview-tabs">
        {['Recent handoffs', 'Most used', 'Current holders'].map((x) => (
          <button key={x} aria-pressed={x === view} onClick={() => setView(x)}>
            {t(x)}
          </button>
        ))}
      </div>
      <div className="bulk-list">
        {view === 'Current holders'
          ? [...custody].map(([name, n]) => (
              <button key={name} onClick={() => select(name)}>
                {name} · {n}
              </button>
            ))
          : view === 'Most used'
            ? popular.map(([tag, n]) => (
                <button key={tag} onClick={() => select(tag)}>
                  #{tag} · {models.get(tag)} · {n}×
                </button>
              ))
            : history.slice(0, 10).map((r) => (
                <button key={r.id} onClick={() => select(r.tag)}>
                  #{r.tag} · {t(r.event === 'Issue' ? 'Issued' : 'Returned')}{' '}
                  {r.person} · {new Date(r.from).toLocaleString(lang)}
                </button>
              ))}
        {!(view === 'Current holders' ? custody.size : history.length) && (
          <small>{t('No matching items.')}</small>
        )}
      </div>
    </details>
  );
}
