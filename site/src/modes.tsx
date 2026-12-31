import {TableExport} from './TableExport';
import type {Board, Counter, Mode} from './model';
import type {Controls, Edit} from './controls';
import {useEffect, useState} from 'react';
import {useLocale} from './locale';
import Icon from './Icon';
import {Handle} from './Sortable';
import {colors, localDay, finishSet, record} from './model';
import './modes.css';

// The scale sweeps 246 degrees with a major mark every fifth tick.
const arc = 'M90.48 307.25 A166 166 0 1 1 369.52 307.25';
const ticks = Array.from({length: 61}, (_, i) => {
  const angle = ((-123 + i * 4.1) * Math.PI) / 180;
  const point = (r: number) => [
    230 + r * Math.sin(angle),
    217 - r * Math.cos(angle),
  ];
  const [x1, y1] = point(183);
  const [x2, y2] = point(i % 5 ? 190 : 198);
  return {x1, y1, x2, y2, strokeWidth: i % 5 ? 1.65 : 2.5};
});
function findCounter(b: Board, id: string) {
  const c = b.items.find((x) => x.id === id);
  if (!c) throw new Error('Missing counter');
  return c;
}
function Tile({c}: {c: Counter}) {
  return (
    <span className="tile" style={{'--tone': colors[c.color]}}>
      <Icon name={c.icon} size={22} />
    </span>
  );
}
export function selectedCounter(b: Board) {
  return b.items.find((c) => c.id === b.selected) || b.items[0];
}
export function dialMode(mode: Mode) {
  return ['Focus', 'Workout', 'Countdown'].includes(mode);
}
function Rest({until, skip}: {until?: number; skip: () => void}) {
  const {t} = useLocale();
  const [now, set] = useState(Date.now);
  useEffect(() => {
    if (!until || until <= Date.now()) {
      return;
    }
    const timer = setInterval(() => {
      set(Date.now());
      if (Date.now() >= until) {
        clearInterval(timer);
      }
    }, 500);
    return () => clearInterval(timer);
  }, [until]);
  const left = Math.ceil(((until ?? 0) - now) / 1000);
  if (!until || left <= 0) {
    return null;
  }
  return (
    <div className="rest row">
      <strong>
        {t('Rest')} · {Math.floor(left / 60)}:
        {String(left % 60).padStart(2, '0')}
      </strong>
      <button onClick={skip}>{t('Skip')}</button>
    </div>
  );
}
export function Dial({
  c,
  b,
  edit,
  change,
  open,
  undo,
  canUndo,
  expanded = false,
}: Controls & {c: Counter; expanded?: boolean}) {
  const {t, name} = useLocale();
  const workout = b.mode === 'Workout';
  const down = b.mode === 'Countdown';
  const target = down ? c.start : c.goal;
  const ratio = target
    ? Math.max(0, Math.min(1, (down ? target - c.value : c.value) / target))
    : 0;
  const done = ratio >= 1;
  const direction = down ? -1 : 1;
  const blocked = down ? c.value <= 0 : c.value >= c.max;
  const finish = () =>
    edit((board, d) => finishSet(d, findCounter(board, c.id)), t('Set saved'));
  return (
    <div className="dial panel">
      <div className="row">
        <button className="dial-name" onClick={() => open('Edit counter', c)}>
          <Tile c={c} />
          <span>{name(c)}</span>
          <Icon name="edit" size={16} />
        </button>
        <div className="dial-tools">
          <button aria-label={t('Undo')} disabled={!canUndo} onClick={undo}>
            <Icon name="undo" size={17} />
            <span>{t('Undo')}</span>
          </button>
          {!expanded && (
            <button
              aria-label={t('Open focus')}
              onClick={() => open('Focus', c)}
            >
              <Icon name="focus" />
            </button>
          )}
          <button
            aria-label={t('Options for') + ' ' + name(c)}
            onClick={() => open('Counter options', c)}
          >
            <Icon name="more" />
          </button>
        </div>
      </div>
      <button
        className={'dial-face' + (done ? ' complete' : '')}
        aria-label={t('Tap to count') + ' · ' + name(c)}
        disabled={blocked}
        onClick={() => change(c, direction)}
      >
        <svg aria-hidden="true" viewBox="0 0 460 352">
          <path
            d={arc}
            fill="none"
            stroke="var(--line)"
            strokeWidth="16"
            strokeLinecap="round"
          />
          <path
            d={arc}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="16"
            strokeLinecap="round"
            visibility={ratio ? 'visible' : 'hidden'}
            pathLength="100"
            strokeDasharray={100 * ratio + ' 100'}
          />
          {ticks.map((tick, i) => (
            <line
              key={i}
              {...tick}
              strokeLinecap="round"
              stroke={
                ratio && i <= ratio * 60
                  ? 'var(--accent)'
                  : i % 5
                    ? 'var(--line)'
                    : 'var(--muted)'
              }
            />
          ))}
          {target && (
            <g fontSize="15" textAnchor="middle" fill="var(--muted)">
              <text x="108" y="338">
                {down ? target : 0}
              </text>
              <text x="352" y="338">
                {down ? 0 : target}
              </text>
            </g>
          )}
        </svg>
        <span className="readout">
          <span>
            {workout
              ? t('Set') +
                ' ' +
                String((c.sets?.length || 0) + 1).padStart(2, '0')
              : t(down ? 'Remaining' : 'Count')}
          </span>
          <b
            aria-live="polite"
            style={{'--digits': Math.max(2, String(c.value).length)}}
          >
            {c.value}
          </b>
          <span>
            {done
              ? '✓ ' + t(down ? 'Complete' : 'Goal reached')
              : down
                ? t('Start value') + ' · ' + target
                : target
                  ? t('To goal') + ' · ' + (target - c.value)
                  : t('No target')}
          </span>
        </span>
      </button>
      {workout && (
        <Rest
          key={c.until}
          until={c.until}
          skip={() =>
            edit(
              (board) => {
                delete findCounter(board, c.id).until;
              },
              '',
              false,
            )
          }
        />
      )}
      <div className="dial-actions">
        <button
          aria-label={t(down ? 'Increase' : 'Decrease') + ' ' + name(c)}
          disabled={down ? c.value >= c.max : c.value <= c.min}
          onClick={() => change(c, down ? 1 : -1)}
        >
          <Icon name={down ? 'plus' : 'minus'} size={23} />
        </button>
        <button
          className="count-action"
          disabled={blocked}
          onClick={() => change(c, direction)}
        >
          <Icon name={down ? 'minus' : 'plus'} size={24} />
          {c.step === 1 ? t(down ? 'Subtract' : 'Count') : c.step}
        </button>
        <button
          disabled={workout && !c.value}
          onClick={workout ? finish : () => change(c, 0)}
        >
          <Icon name={workout ? 'done' : 'reset'} />
          {t(workout ? 'Finish set' : 'Reset')}
        </button>
      </div>
    </div>
  );
}
export function Instrument(
  props: Controls & {
    select: (c: Counter) => void;
    move: (from: string, to: string) => void;
  },
) {
  const {b, select, open, move} = props;
  const {t, name} = useLocale();
  const c = selectedCounter(b);
  const values = [...(c.sets || []).map((x) => x.value), c.value];
  const max = Math.max(1, c.goal ?? 0, ...values.slice(-3));
  return (
    <>
      <div className="instrument">
        <Dial key={c.id} {...props} c={c} />
        <aside>
          <div className="panel">
            <div className="row">
              <h2>{t('Counters')}</h2>
              <small>{b.items.length}</small>
            </div>
            <div className="switcher">
              {b.items.map((x) => (
                <div key={x.id} data-sort={x.id} data-selected={x === c}>
                  <Handle
                    whole
                    className="tile-handle"
                    name={name(x)}
                    move={move}
                    onClick={() => select(x)}
                  >
                    <Tile c={x} />
                  </Handle>
                  <button aria-pressed={x === c} onClick={() => select(x)}>
                    <span>{name(x)}</span>
                    <strong>
                      {x.value}
                      {(x.goal || x.start) && (
                        <small> / {x.start || x.goal}</small>
                      )}
                    </strong>
                  </button>
                </div>
              ))}
            </div>
          </div>
          {b.mode === 'Workout' ? (
            <div className="panel breakdown">
              <div className="row">
                <h2>{t('Set history')}</h2>
                <button onClick={() => open('Logbook')}>
                  {t('View log')} ↗
                </button>
              </div>
              {values.slice(-3).map((value, i, arr) => (
                <div className="bar" key={i}>
                  <span>
                    {t('Set')} {values.length - arr.length + i + 1}
                  </span>
                  <div className="track">
                    <div style={{width: (100 * value) / max + '%'}} />
                  </div>
                  <b>{value}</b>
                </div>
              ))}
              <div className="row total">
                <small>
                  {t('Total reps')} · {name(c)}
                </small>
                <b>{values.reduce((n, x) => n + x, 0)}</b>
              </div>
            </div>
          ) : (
            <div className="panel row">
              <button onClick={() => open('Set value', c)}>
                {t('Set value')}
              </button>
              <button onClick={() => open('History')}>{t('History')} ↗</button>
            </div>
          )}
        </aside>
      </div>
      <div className="keys">
        <kbd>{t('Space')}</kbd>
        {t(b.mode === 'Countdown' ? 'Subtract' : 'Count')} <kbd>1–9</kbd>
        {t('Switch counter')} <kbd>F</kbd>
        {t('Focus')} <kbd>Ctrl Z</kbd>
        {t('Undo')}
      </div>
    </>
  );
}
export function Logbook({b}: {b: Board}) {
  const {lang, t, name} = useLocale();
  const rows = b.items.flatMap((c) =>
    [...(c.sets || []), {value: c.value, time: c.updated}].map((s, i) => [
      name(c),
      i + 1,
      s.value,
      t(i === (c.sets?.length || 0) ? 'Current' : 'Finished'),
      new Date(s.time).toISOString(),
    ]),
  );
  return (
    <>
      <TableExport
        file="sets.csv"
        label="Download sets CSV"
        rows={[['Counter', 'Set', 'Value', 'Status', 'Time'].map(t), ...rows]}
      />
      {b.items.map((c) => (
        <div key={c.id}>
          <h3>{name(c)}</h3>
          {c.sets?.map((s, i) => (
            <p key={i} className="row">
              <small>{new Date(s.time).toLocaleString(lang)}</small>
              {t('Set')} {i + 1}
              <b>{s.value}</b>
            </p>
          ))}
          <p className="row">
            {t('Current')}
            <b>{c.value}</b>
          </p>
        </div>
      ))}
    </>
  );
}
export function HabitDays({c}: {c: Counter}) {
  const {t, lang} = useLocale();
  const days = new Set(c.days || []);
  const date = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d;
  };
  let i = days.has(localDay()) ? 0 : 1;
  let streak = 0;
  while (days.has(localDay(date(i++)))) {
    streak++;
  }
  return (
    <div className="habit">
      <b>
        {t('Streak')} · {streak}
      </b>
      <div className="row" aria-label={t('Last 7 days')}>
        {Array.from({length: 7}, (_, i) => {
          const d = date(6 - i);
          const hit = days.has(localDay(d));
          return (
            <span key={i} title={d.toLocaleDateString(lang)}>
              {d.toLocaleDateString(lang, {weekday: 'narrow'})}
              <b>{hit ? '✓' : '·'}</b>
            </span>
          );
        })}
      </div>
    </div>
  );
}
export function Summary({b, edit}: {b: Board; edit: Edit}) {
  const {name, t, lang} = useLocale();
  if (b.mode === 'Inventory') {
    return (
      <div className="summary row stock">
        <strong>
          {t('Stock total')} · {b.items.reduce((s, c) => s + c.value, 0)}
        </strong>
        <a href={lang === 'hr' ? '/hr/ledgers/' : '/ledgers/'}>
          {t('Ledgers')} ↗
        </a>
      </div>
    );
  }
  if (b.mode !== 'Scoreboard' || b.items.length < 2) {
    return null;
  }
  const [first, second] = [...b.items].sort((a, b) => b.value - a.value);
  return (
    <div className="row summary">
      <strong>
        {first.value === second.value
          ? t('Tie')
          : name(first) +
            ' · ' +
            t('Lead') +
            ' +' +
            (first.value - second.value)}
      </strong>
      <button
        onClick={() => {
          if (window.confirm(t('Reset all scores?'))) {
            edit(
              (a, d) =>
                a.items.forEach((c) =>
                  record(
                    d,
                    c,
                    Math.min(c.max, Math.max(c.min, 0)),
                    'Game reset',
                  ),
                ),
              t('Round started'),
            );
          }
        }}
      >
        {t('New game')}
      </button>
    </div>
  );
}
