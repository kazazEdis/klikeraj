import {useOwnerSession} from './equipment/useOwnerSession';
import type {Workspace, Counter, Mode} from './model';
import type {Panel, Edit, Open, Change} from './controls';
import {lazy, Suspense, useEffect, useRef, useState} from 'react';
import Icon from './Icon';
import {
  oneOf,
  active,
  initial,
  key,
  validate,
  due,
  resetValue,
  modes,
  switchMode,
  record,
  colors,
  uid,
} from './model';
import {readCounters, writeCounters} from './records';
import {driveOffered} from './sync/gate';
import {Editor, Boards, History, Files, Settings} from './Panels';
import './App.css';
import Boundary from './Boundary';
import {Handle, reorder} from './Sortable';
import {useLocale, LanguageSelect} from './locale';
import {
  Dial,
  Instrument,
  Summary,
  Logbook,
  HabitDays,
  dialMode,
  selectedCounter,
} from './modes';

const Loans = lazy(() => import('./loans/Ledgers'));
// Counting must keep working when the login cannot load.
const Account = lazy(() =>
  import('./sync/Account').catch(() => ({default: LoginFailed})),
);
function LoginFailed() {
  const {t} = useLocale();
  return (
    <button onClick={() => location.reload()}>
      {t('Login did not load. Try again')}
    </button>
  );
}
const Equipment = lazy(() => import('./equipment/Equipment'));
function load(): {raw?: string | null; data: Workspace; blocked?: boolean} {
  try {
    const raw = readCounters();
    return {raw, data: raw === null ? initial() : validate(JSON.parse(raw))};
  } catch {
    return {data: initial(), blocked: true};
  }
}
function Modal({
  title,
  close,
  children,
  large,
}: {
  title: Panel;
  close: () => void;
  children: React.ReactNode;
  large: boolean;
}) {
  const {t} = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={large ? 'large' : ''}
      aria-label={t(title)}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) {
          close();
        }
      }}
    >
      <section>
        <div className="row">
          <h2>{t(title)}</h2>
          <button aria-label={t('Close')} onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
function Card({
  c,
  change,
  open,
  select,
  move,
  mode,
}: {
  c: Counter;
  change: Change;
  open: Open;
  select: (c: Counter) => void;
  move: (from: string, to: string) => void;
  mode: Mode;
}) {
  const {t, name} = useLocale();
  const percent = c.goal
    ? Math.min(100, Math.max(0, (100 * c.value) / c.goal))
    : 0;
  const timer = useRef<number>();
  const repeated = useRef(false);
  function stop() {
    clearTimeout(timer.current);
  }
  useEffect(() => stop, []);
  function count(sign: -1 | 1) {
    const label = t(sign > 0 ? 'Increase' : 'Decrease');
    return (
      <button
        className={sign > 0 ? 'plus' : 'minus'}
        disabled={sign > 0 ? c.value >= c.max : c.value <= c.min}
        title={label + ' · ' + c.step}
        aria-label={label + ' ' + name(c)}
        onPointerDown={(e) => {
          if (e.button !== 0) {
            return;
          }
          stop();
          repeated.current = false;
          function repeat() {
            repeated.current = true;
            change(c, sign);
            timer.current = window.setTimeout(repeat, 125);
          }
          timer.current = window.setTimeout(repeat, 500);
        }}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => {
          if (!e.detail || !repeated.current) {
            change(c, sign);
          }
        }}
      >
        <Icon name={sign > 0 ? 'plus' : 'minus'} size={26} />
        {c.step !== 1 && c.step < 100 && c.step}
      </button>
    );
  }
  return (
    <article
      style={{'--tone': colors[c.color]}}
      onPointerDown={() => select(c)}
      onFocus={() => select(c)}
      data-sort={c.id}
    >
      <div className="row top">
        <Handle whole className="badge" name={name(c)} move={move}>
          <Icon name={c.icon} size={22} />
        </Handle>
        <button className="name" onClick={() => open('Edit counter', c)}>
          {name(c)}
        </button>
        {
          <button
            aria-label={t('Options for') + ' ' + name(c)}
            onClick={() => open('Counter options', c)}
          >
            <Icon name="more" />
          </button>
        }
      </div>
      <div className="controls">
        {count(-1)}
        <button
          className="value"
          aria-label={t('Set value for') + ' ' + name(c)}
          onClick={() => open('Set value', c)}
          style={{'--digits': String(c.value).length}}
        >
          <span aria-live="polite">{c.value}</span>
        </button>
        {count(1)}
      </div>
      <div className="goal">
        {c.goal ? (
          <>
            <div className="row">
              <span>
                {percent === 100
                  ? '✓ ' + t('Goal reached')
                  : t('Goal') + ' · ' + c.goal}
              </span>
              <b>{Math.floor(percent)}%</b>
            </div>
            <div className="track">
              <div style={{width: percent + '%'}} />
            </div>
          </>
        ) : (
          <button onClick={() => open('Edit counter', c)}>
            + {t('Set a goal')}
          </button>
        )}
      </div>
      {mode === 'Habit' && <HabitDays c={c} />}
      {mode === 'Inventory' && (
        <div className="row batch">
          <button
            disabled={c.value <= c.min}
            onClick={() => change(c, -1, c.batch ?? 10)}
          >
            −{c.batch ?? 10}
          </button>
          <span>{t('Batch size')}</span>
          <button
            disabled={c.value >= c.max}
            onClick={() => change(c, 1, c.batch ?? 10)}
          >
            +{c.batch ?? 10}
          </button>
        </div>
      )}
      <div className="row foot">
        <button onClick={() => change(c, 0)}>
          <Icon name="reset" size={16} />
          {t('Reset')}
        </button>
        {
          <button onClick={() => open('Focus', c)}>
            <Icon name="focus" size={16} />
            {t('Focus')}
          </button>
        }
      </div>
    </article>
  );
}
export default function App() {
  const {t, name, lang, equipment, loans, navigate} = useLocale();
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches,
  );
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const update = () => setSystemDark(media.matches);
    media?.addEventListener?.('change', update);
    return () => media?.removeEventListener?.('change', update);
  }, []);
  const [start] = useState(load);
  const [data, set] = useState(start.data);
  const current = useRef(data);
  const raw = useRef(start.raw);
  const unsaved = useRef(false);
  const [warning, warn] = useState(
    start.blocked
      ? 'Storage unavailable or unreadable. Changes are temporary. Export a backup.'
      : '',
  );
  const [panel, show] = useState<Panel | ''>(
    window.location.hash.startsWith('#template-') ? 'Boards' : '',
  );
  const [id, pick] = useState('');
  const [query, search] = useState('');
  const [toast, say] = useState('');
  const stack = useRef<Workspace[]>([]);
  const timeout = useRef<number>();
  const selected = useRef('');
  const b = active(data);
  const item = b.items.find((x) => x.id === id);
  const mode = b.mode || 'Classic';
  // Another tab may delete or move the counter behind an open panel.
  const orphaned = !!panel && !!id && !item;
  useEffect(() => {
    if (orphaned) show('');
  }, [orphaned]);
  const ownerSession = useOwnerSession();
  useEffect(() => {
    if (!location.hash) show('');
  }, [equipment, loans]);
  const instrument = dialMode(mode) && b.items.length > 0;
  const dark = data.theme === 'Dark' || (data.theme === 'System' && systemDark);
  const open: Open = (name, c) => {
    pick(c?.id ?? '');
    show(name);
  };
  const close = () => {
    show('');
    if (window.location.hash.startsWith('#template-')) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  };
  function notify(text: string) {
    say(text);
    clearTimeout(timeout.current);
    timeout.current = window.setTimeout(() => say(''), 5200);
  }
  // Take over a newer saved workspace unless this tab holds unsaved work. Keep
  // this tab on its own board so two boards can stay open side by side.
  function adopt() {
    if (start.blocked || unsaved.current) return;
    try {
      const latest = readCounters();
      if (latest === null || latest === raw.current) return;
      const next = validate(JSON.parse(latest));
      const own = current.current.active;
      if (next.boards.some((x) => x.id === own && !x.archived))
        next.active = own;
      raw.current = latest;
      current.current = next;
      // An undo step from before the change would discard the other tab's work.
      stack.current = [];
      set(next);
      say('');
    } catch {
      // Unreadable data stays untouched. The next save warns about it.
    }
  }
  function save(next: Workspace) {
    current.current = next;
    set(next);
    unsaved.current = true;
    if (start.blocked) {
      return;
    }
    try {
      const json = JSON.stringify(next);
      if (!writeCounters(raw.current, json)) {
        warn(
          'Another tab changed these counters. Export your work and reload to continue saving.',
        );
        return;
      }
      raw.current = json;
      unsaved.current = false;
      warn('');
    } catch {
      warn('Unable to save on this device. Export a backup before leaving.');
    }
  }
  function edit(fn: Parameters<Edit>[0], message = '', remember = true) {
    adopt();
    const old = current.current;
    const next: Workspace = structuredClone(old);
    if (fn(active(next), next) === false) {
      return;
    }
    if (remember) {
      stack.current = [old, ...stack.current.slice(0, 29)];
    }
    save(next);
    if (message) {
      notify(message);
    }
  }
  function undo() {
    adopt();
    const prior = stack.current.shift();
    if (prior) {
      save({
        ...prior,
        theme: current.current.theme,
        compact: current.current.compact,
        vibrate: current.current.vibrate,
      });
      search('');
      close();
      say('');
    }
  }
  function change(c: Counter, sign: -1 | 0 | 1, batch?: number) {
    edit(
      (board, d) => {
        const x = board.items.find((i) => i.id === c.id);
        if (!x) {
          return false;
        }
        const value = sign
          ? Math.min(x.max, Math.max(x.min, x.value + (batch ?? x.step) * sign))
          : resetValue(board, x);
        if (x.value === value) {
          return false;
        }
        if (d.vibrate) {
          navigator.vibrate?.(12);
        }
        say('');
        delete x.until;
        if (x.goal && value >= x.goal && x.value < x.goal) {
          notify(name(x) + ' · ' + t('Goal reached'));
        }
        record(
          d,
          x,
          value,
          sign === 0 ? 'Reset' : sign > 0 ? 'Added' : 'Subtracted',
        );
      },
      sign ? '' : t('Counter reset'),
    );
  }
  function chooseCounter(c: Counter) {
    edit(
      (a) => {
        a.selected = c.id;
        say('');
      },
      '',
      false,
    );
    if (
      (document.querySelector('.dial')?.getBoundingClientRect().top ?? 0) < 0
    ) {
      window.scrollTo(0, 0);
    }
  }
  function move(from: string, to: string) {
    edit((board) => {
      const a = board.items.findIndex((x) => x.id === from);
      const i = board.items.findIndex((x) => x.id === to);
      if (a < 0 || i < 0 || a === i) {
        return false;
      }
      // Without a choice the dial shows the first counter; keep that one.
      board.selected = selectedCounter(board).id;
      board.items = reorder(board.items, a, i);
    });
  }
  useEffect(() => {
    const tick = () => edit((_, d) => due(d), 'Scheduled reset');
    tick();
    const interval = setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    const sync = (e: StorageEvent) => {
      if (e.key === key) adopt();
    };
    window.addEventListener('storage', sync);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('storage', sync);
    };
    // Uses refs so timers always operate on the latest board.
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = data.theme;
    document.documentElement.dataset.dark = String(!!dark);
    document
      .querySelector('meta[name=theme-color]')
      ?.setAttribute('content', dark ? '#191a1c' : '#f8f8f5');
    function shortcut(e: KeyboardEvent) {
      if (loans || equipment || !(e.target instanceof Element)) return;
      if (e.target.matches('input,textarea,select') || e.altKey || e.repeat) {
        return;
      }
      if (e.metaKey || e.ctrlKey) {
        if (e.key === 'z' && (!panel || panel === 'Focus')) {
          e.preventDefault();
          undo();
        }
        return;
      }
      if (panel && panel !== 'Focus') {
        return;
      }
      const c = panel
        ? item
        : instrument
          ? selectedCounter(b)
          : visible.find((x) => x.id === selected.current) || visible[0];
      if (
        !panel &&
        instrument &&
        /^[1-9]$/.test(e.key) &&
        b.items[Number(e.key) - 1]
      ) {
        chooseCounter(b.items[Number(e.key) - 1]);
      }
      if (e.key === 'n' && !panel) {
        open('New counter');
      }
      if (!c) {
        return;
      }
      if (e.key === 'f') {
        panel ? close() : open('Focus', c);
      }
      if (e.key === 'Enter' && !e.target.closest('button,a,summary')) {
        open('Edit counter', c);
      }
      if (
        ['+', '=', '-'].includes(e.key) ||
        (e.key === ' ' && !e.target.closest('button,a,summary'))
      ) {
        e.preventDefault();
        change(
          c,
          e.key === '-' || (e.key === ' ' && mode === 'Countdown') ? -1 : 1,
        );
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });
  const props = {b, data, item, panel, edit, open, close, search};
  const controls = {
    b,
    edit,
    open,
    change,
    undo,
    canUndo: !!stack.current.length,
  };
  const card = (c: Counter) => (
    <Card
      key={c.id}
      {...{c, mode, move, change, open}}
      select={(x) => (selected.current = x.id)}
    />
  );
  const visible = b.items.filter((c) =>
    name(c).toLocaleLowerCase(lang).includes(query.toLocaleLowerCase(lang)),
  );
  const index = item ? b.items.indexOf(item) : -1;
  return (
    <>
      <header>
        <div className="wrap row">
          <a className="logo" href={lang === 'hr' ? '/hr/' : '/'}>
            <img src="/favicon.svg" width="36" height="36" alt="" />
            Klikeraj
          </a>
          <nav>
            {!equipment && !loans && (
              <>
                {mode === 'Workout' && (
                  <button
                    title={t('Logbook')}
                    aria-label={t('Logbook')}
                    onClick={() => open('Logbook')}
                  >
                    <Icon name="log" />
                    <span>{t('Logbook')}</span>
                  </button>
                )}
                <button
                  title={t('History')}
                  aria-label={t('History')}
                  onClick={() => open('History')}
                >
                  <Icon name="history" />
                  <span>{t('History')}</span>
                </button>
                <button
                  title={t('Export and import')}
                  aria-label={t('Export and import')}
                  onClick={() => open('Export & import')}
                >
                  <Icon name="export" />
                  <span>{t('Export')}</span>
                </button>
              </>
            )}
            {driveOffered && (
              <Suspense fallback={null}>
                <Account />
              </Suspense>
            )}
            <LanguageSelect />
            <button
              title={t(dark ? 'Use light mode' : 'Use dark mode')}
              aria-label={t(dark ? 'Use light mode' : 'Use dark mode')}
              onClick={() =>
                edit(
                  (_, d) => {
                    d.theme = dark ? 'Light' : 'Dark';
                  },
                  '',
                  false,
                )
              }
            >
              <Icon name={dark ? 'sun' : 'moon'} />
            </button>
            <button
              title={t('Settings')}
              aria-label={t('Settings')}
              onClick={() => open('Settings')}
            >
              <Icon name="settings" />
            </button>
          </nav>
        </div>
      </header>
      <main className="wrap">
        {!equipment && (
          <nav className="app-switch" aria-label="Klikeraj">
            {loans ? (
              <a href={lang === 'hr' ? '/hr/' : '/'}>{t('Counters')}</a>
            ) : (
              <b aria-current="page">{t('Counters')}</b>
            )}
            {loans ? (
              <b aria-current="page">{t('Ledgers')}</b>
            ) : (
              <a href={lang === 'hr' ? '/hr/ledgers/' : '/ledgers/'}>
                {t('Ledgers')}
              </a>
            )}
          </nav>
        )}
        {loans ? (
          <Boundary key="ledgers">
            <Suspense fallback={<p>{t('Loading…')}</p>}>
              <Loans />
            </Suspense>
          </Boundary>
        ) : equipment ? (
          <Boundary key="inventory">
            <Suspense fallback={<p>{t('Loading…')}</p>}>
              <Equipment {...ownerSession} />
            </Suspense>
          </Boundary>
        ) : (
          <>
            {warning && <p role="alert">{t(warning)}</p>}
            <div className="heading row">
              <div>
                <h1>
                  <button
                    title={t('Manage boards')}
                    onClick={() => open('Boards')}
                  >
                    {name(b)}
                    <Icon name="down" size={23} />
                  </button>
                </h1>
                <small>
                  <span className="quantity">
                    {t('Counters')} · {b.items.length} ·{' '}
                  </span>
                  {warning ? t('Unsaved') : '✓ ' + t('Saved on this device')}
                </small>
              </div>
              <div className="head-actions">
                <select
                  aria-label={t('Mode')}
                  className="mode"
                  value={mode}
                  onChange={(e) => {
                    const target = e.target.value;
                    if (target === 'Ledgers') {
                      navigate(lang === 'hr' ? '/hr/ledgers/' : '/ledgers/');
                      return;
                    }
                    if (!oneOf(modes, target)) return;
                    const isNew = !data.boards.some(
                      (x) => !x.archived && (x.mode || 'Classic') === target,
                    );
                    edit((_, d) => switchMode(d, target), '', isNew);
                    // Return keyboard control to the counter after a mode change.
                    e.currentTarget.blur();
                    search('');
                    say('');
                  }}
                >
                  {modes.map((m) => (
                    <option key={m} value={m}>
                      {t(m)}
                    </option>
                  ))}
                  <option value="Ledgers">{t('Ledgers')}</option>
                </select>
                <button
                  className="primary"
                  aria-label={t('New counter')}
                  onClick={() => open('New counter')}
                >
                  <Icon name="plus" />
                  <span>{t('New counter')}</span>
                </button>
              </div>
            </div>
            {instrument && (
              <Instrument {...controls} select={chooseCounter} move={move} />
            )}
            <div className={instrument ? 'print-only' : ''}>
              <Summary b={b} edit={edit} />
              <div className="row tools">
                <div className="seg">
                  {['Grid', 'List'].map((name, i) => (
                    <button
                      key={name}
                      aria-label={t(name + ' view')}
                      aria-pressed={!!i === data.compact}
                      onClick={() =>
                        edit(
                          (_, d) => {
                            d.compact = !!i;
                          },
                          '',
                          false,
                        )
                      }
                    >
                      <Icon name={i ? 'list' : 'grid'} size={17} />
                    </button>
                  ))}
                </div>
                {(b.items.length > 3 || query) && (
                  <input
                    type="search"
                    aria-label={t('Filter counters')}
                    placeholder={t('Find a counter')}
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                )}
                <button disabled={!stack.current.length} onClick={undo}>
                  <Icon name="undo" size={17} /> {t('Undo')}
                </button>
              </div>
              <div className={data.compact ? 'cards compact' : 'cards'}>
                {visible.map((c) => card(c))}
              </div>
              {!visible.length && (
                <p>
                  {query
                    ? t('No matching counters.')
                    : t('Create a counter to get started.')}
                </p>
              )}
            </div>
          </>
        )}
      </main>
      <footer className="wrap">
        <a
          href={
            (lang === 'hr' ? '/hr/' : '/') +
            (equipment ? 'borrow-tracker/' : 'guides/')
          }
        >
          {lang === 'hr' ? 'Vodiči' : 'Guides'}
        </a>
        <a href={lang === 'hr' ? '/hr/privacy/' : '/privacy/'}>
          {lang === 'hr' ? 'Privatnost' : 'Privacy'}
        </a>
        <a href={lang === 'hr' ? '/hr/terms/' : '/terms/'}>
          {lang === 'hr' ? 'Uvjeti' : 'Terms'}
        </a>
      </footer>
      {panel && (
        <Modal
          key={panel}
          title={panel}
          close={close}
          large={panel === 'Focus'}
        >
          {panel === 'Focus' && item && (
            <Dial {...controls} c={item} expanded />
          )}
          {panel === 'Logbook' && <Logbook b={b} />}
          {['New counter', 'Edit counter', 'Set value'].includes(panel) && (
            <Editor {...props} />
          )}
          {panel === 'Boards' && <Boards {...props} />}
          {panel === 'History' && <History {...props} />}
          {panel === 'Settings' && <Settings {...props} />}
          {panel === 'Export & import' && <Files {...props} />}
          {panel === 'Counter options' && item && (
            <div className="options">
              <button onClick={() => open('Edit counter', item)}>
                {t('Edit counter')}
              </button>
              <button onClick={() => open('Set value', item)}>
                {t('Set value')}
              </button>
              <button
                onClick={() => {
                  change(item, 0);
                  close();
                }}
              >
                {t('Reset')}
              </button>
              <button
                onClick={() => {
                  edit((a) => {
                    const i = a.items.findIndex((x) => x.id === item.id);
                    if (i < 0) return false;
                    a.items.splice(i + 1, 0, {...a.items[i], id: uid()});
                  }, t('Counter duplicated'));
                  close();
                }}
              >
                {t('Duplicate')}
              </button>
              {[-1, 1].map((n) => (
                <button
                  key={n}
                  disabled={!b.items[index + n]}
                  onClick={() => {
                    move(id, b.items[index + n].id);
                    close();
                  }}
                >
                  {t(n < 0 ? 'Move earlier' : 'Move later')}
                </button>
              ))}
              <button
                className="danger"
                onClick={() => {
                  edit((a) => {
                    const i = a.items.findIndex((x) => x.id === item.id);
                    if (i < 0) return false;
                    a.items.splice(i, 1);
                  }, t('Counter deleted'));
                  close();
                }}
              >
                {t('Delete counter')}
              </button>
            </div>
          )}
          {toast && (
            <button onClick={undo}>
              {t(toast)} · {t('Undo')}
            </button>
          )}
        </Modal>
      )}
      {toast && !panel && (
        <div role="status" className="toast">
          {t(toast)}
          <button onClick={undo}>{t('Undo')}</button>
        </div>
      )}
    </>
  );
}
