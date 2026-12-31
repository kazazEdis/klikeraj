import {TableExport} from './TableExport';
import type {Board, Workspace} from './model';
import type {PanelProps} from './controls';
import {useLocale, LanguageSelect} from './locale';
import {shareLink} from './Share';
import {useState} from 'react';
import Icon from './Icon';
import {Handle, reorder} from './Sortable';
import {
  modes,
  oneOf,
  schedules,
  themes,
  preset as createPreset,
  validInMode,
  localDay,
  counter,
  limit,
  colors,
  symbols,
  record,
  uid,
  validate,
  download,
} from './model';
export function Editor({
  b,
  data,
  item,
  panel,
  edit,
  close,
  search,
}: PanelProps) {
  const {t, name} = useLocale();
  const [x, set] = useState(() => {
    if (item) {
      return {...item, name: name(item)};
    }
    const c = counter('', b.items.length % 6);
    if (b.mode === 'Countdown') {
      c.value = 10;
      c.start = 10;
    }
    if (b.mode === 'Habit') {
      c.reset = 'Daily';
      c.goal = 1;
    }
    return c;
  });
  const [opened] = useState(item?.value);
  const [target, to] = useState(b.id);
  const [more, expand] = useState(!!item);
  const [error, explain] = useState('');
  function fail(message: string) {
    explain(message);
    expand(true);
  }
  const only = panel === 'Set value';
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const updated = {
      ...x,
      name: x.name.trim(),
      defaultName: false,
    };
    if (item?.defaultName && updated.name === name(item)) {
      updated.name = item.name;
      updated.defaultName = true;
    }
    if (!validInMode(updated, b.mode)) {
      return fail(
        t(
          b.mode === 'Countdown'
            ? 'Starting value must be within the limits.'
            : 'Use zero as the minimum.',
        ),
      );
    }
    if (!updated.name) {
      return fail(t('Choose a name.'));
    }
    if (x.min >= x.max || x.value < x.min || x.value > x.max) {
      return fail(
        t('Maximum must exceed minimum. Keep the count within both bounds.'),
      );
    }
    if (
      updated.goal !== null &&
      (updated.goal <= x.min || updated.goal > x.max)
    ) {
      return fail(t('Choose a goal above minimum and at or below maximum.'));
    }
    edit(
      (a, d) => {
        if (item) {
          const i = a.items.findIndex((y) => y.id === item.id);
          const old = a.items[i];
          if (!old) return false;
          // Another tab may have counted while this form was open. Keep that
          // progress unless the value itself was edited here.
          if (x.value === opened)
            updated.value = Math.min(x.max, Math.max(x.min, old.value));
          updated.sets = old.sets;
          updated.until = old.until;
          updated.days = old.days;
          if (
            old.value !== updated.value ||
            (b.mode === 'Habit' && old.goal !== updated.goal)
          ) {
            old.goal = updated.goal;
            record(d, old, updated.value, 'Edited');
            if (b.mode === 'Habit') {
              updated.days = old.days;
            }
          }
          a.items.splice(i, 1);
          if (a.id === target) {
            a.items.splice(i, 0, {...updated, updated: Date.now()});
            return;
          }
        }
        const dest = d.boards.find((y) => y.id === target);
        if (!dest) return false;
        const added = {...updated, updated: Date.now()};
        dest.items.push(added);
        dest.selected = added.id;
        if (
          dest.mode === 'Habit' &&
          added.goal !== null &&
          added.value >= added.goal
        ) {
          record(d, added, added.value, 'Edited');
        }
      },
      item ? t('Changes saved') : t('Counter created'),
    );
    search('');
    close();
  }
  const field = (
    key: 'value' | 'goal' | 'min' | 'max' | 'step' | 'rest' | 'batch' | 'start',
    label: string,
    min = -limit,
  ) => (
    <label>
      {t(label)}
      <input
        type="number"
        min={min}
        max={key === 'rest' ? 3600 : limit}
        required={key !== 'goal' || b.mode === 'Habit'}
        placeholder={t('Optional')}
        value={
          Number.isNaN(x[key])
            ? ''
            : (x[key] ?? (key === 'batch' ? 10 : key === 'rest' ? 60 : ''))
        }
        onFocus={(e) => e.target.select()}
        onChange={(e) =>
          set({
            ...x,
            ...(key === 'start' && Object.is(x.value, x.start)
              ? {value: e.target.valueAsNumber}
              : {}),
            [key]:
              key === 'goal' && e.target.value === ''
                ? null
                : e.target.valueAsNumber,
          })
        }
      />
    </label>
  );
  return (
    <form onSubmit={submit}>
      {!only && (
        <label>
          {t('Counter name')}
          <input
            required
            maxLength={60}
            placeholder={t('What are you counting?')}
            value={x.name}
            onChange={(e) => set({...x, name: e.target.value})}
          />
        </label>
      )}
      <div className="fields">
        {(only || item) && field('value', 'Value')}
        {!only &&
          (b.mode === 'Countdown'
            ? field('start', 'Start value', 1)
            : field('goal', 'Goal', 1))}
      </div>
      {!only && (
        <details
          className="more-options"
          open={more}
          onToggle={(e) => expand(e.currentTarget.open)}
          // A browser cannot point at an invalid field inside a closed section.
          onInvalidCapture={() => expand(true)}
        >
          <summary>{t('More options')}</summary>
          {!item && <div className="fields">{field('value', 'Value')}</div>}
          <div className="fields">
            {field('step', 'Step', 1)}
            {b.mode === 'Inventory' && field('batch', 'Batch size', 1)}
            {b.mode === 'Workout' &&
              field('rest', 'Rest after set (seconds)', 0)}
          </div>
          <div className="fields">
            <label>
              {t('Auto reset')}
              <select
                disabled={b.mode === 'Habit'}
                value={x.reset}
                onChange={(e) => {
                  if (oneOf(schedules, e.target.value))
                    set({...x, reset: e.target.value});
                }}
              >
                {schedules.map((r) => (
                  <option key={r} value={r}>
                    {t(r)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {x.reset !== 'Never' && (
            <small>
              {t(
                x.reset === 'Weekly'
                  ? 'Monday at midnight or on reopening.'
                  : 'At local midnight or on reopening.',
              )}
            </small>
          )}
          <div className="fields">
            {field('min', 'Minimum')}
            {field('max', 'Maximum')}
          </div>
          {data.boards.some(
            (a) =>
              a !== b &&
              !a.archived &&
              (a.mode || 'Classic') === (b.mode || 'Classic'),
          ) && (
            <label>
              {t('Board')}
              <select value={target} onChange={(e) => to(e.target.value)}>
                {data.boards
                  .filter(
                    (a) =>
                      !a.archived &&
                      (a.mode || 'Classic') === (b.mode || 'Classic'),
                  )
                  .map((a) => (
                    <option value={a.id} key={a.id}>
                      {name(a)}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <div className="row palette">
            {colors.map((color, i) => (
              <button
                type="button"
                aria-label={t('Color') + ' ' + (i + 1)}
                key={i}
                style={{background: color}}
                aria-pressed={i === x.color}
                onClick={() => set({...x, color: i})}
              />
            ))}
          </div>
          <div className="row palette">
            {symbols.map((icon) => (
              <button
                type="button"
                key={icon}
                aria-label={t(icon)}
                aria-pressed={x.icon === icon}
                onClick={() => set({...x, icon})}
              >
                <Icon name={icon} />
              </button>
            ))}
          </div>
        </details>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="primary">
        {item ? t('Save changes') : t('Create counter')}
      </button>
    </form>
  );
}
export function Boards({b, data, edit, search, close}: PanelProps) {
  const {t, name} = useLocale();
  const templates = ['Blank', ...modes, 'Attendance', 'Copy'] as const;
  const preset =
    window.location.hash === '#template-Fitness'
      ? 'Workout'
      : templates.find((t) => window.location.hash === '#template-' + t);
  const [template, choose] = useState<(typeof templates)[number]>(
    preset || 'Blank',
  );
  function switchTo(id: string) {
    edit(
      (_, d) => {
        d.active = id;
      },
      '',
      false,
    );
    search('');
    close();
  }
  function moveBoard(from: string, to: string) {
    edit((_, d) => {
      const at = (id: string) => d.boards.findIndex((x) => x.id === id);
      d.boards = reorder(d.boards, at(from), at(to));
    });
  }
  function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(
      new FormData(e.currentTarget).get('title') ?? '',
    ).trim();
    if (!name) {
      return;
    }
    const a = createPreset(
      template === 'Copy' || template === 'Blank' ? 'Classic' : template,
    );
    if (template === 'Copy') {
      a.mode = b.mode;
      a.items = b.items.map((c) => ({...c, id: uid()}));
    }
    if (template === 'Blank') {
      a.items = [];
    }
    if (name !== t(a.name)) {
      a.name = name;
      a.defaultName = false;
    }
    edit((_, d) => {
      d.boards.push(a);
      d.active = a.id;
    }, t('Board created'));
    search('');
    close();
  }
  return (
    <>
      {!preset && (
        <>
          <div>
            {data.boards.map((a) => (
              <div key={a.id} className="row board-row" data-sort={a.id}>
                {data.boards.length > 1 && (
                  <Handle whole name={name(a)} move={moveBoard} />
                )}
                <button disabled={a.archived} onClick={() => switchTo(a.id)}>
                  {a === b ? '✓ ' : ''}
                  {name(a)}
                </button>
                {a !== b && (
                  <button
                    onClick={() =>
                      edit((_, d) => {
                        const board = d.boards.find((x) => x.id === a.id);
                        if (board) board.archived = !a.archived;
                      }, t('Board updated'))
                    }
                  >
                    {a.archived ? t('Restore') : t('Archive')}
                  </button>
                )}
              </div>
            ))}
          </div>
          <form
            key={b.id}
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(
                new FormData(e.currentTarget).get('title') ?? '',
              ).trim();
              if (name) {
                edit((a) => {
                  a.name = name;
                  a.defaultName = false;
                }, t('Board renamed'));
                close();
              }
            }}
          >
            <label>
              {t('Current board')}
              <input
                name="title"
                defaultValue={name(b)}
                required
                maxLength={60}
              />
            </label>
            <button>{t('Rename')}</button>
          </form>
        </>
      )}
      <form onSubmit={create}>
        <label>
          {t('New board')}
          <input
            name="title"
            defaultValue={preset ? t(preset) : ''}
            required
            maxLength={60}
          />
        </label>
        <label>
          {t('Start with')}
          <select
            value={template}
            onChange={(e) => {
              if (oneOf(templates, e.target.value)) choose(e.target.value);
            }}
          >
            {templates.map((x) => (
              <option key={x} value={x}>
                {t(x)}
              </option>
            ))}
          </select>
        </label>
        <button className="primary">{t('Create board')}</button>
      </form>
    </>
  );
}
export function Settings({data, edit}: PanelProps) {
  const {t} = useLocale();
  return (
    <div className="options">
      <label>
        {t('Language')}
        <LanguageSelect full />
      </label>
      <label>
        {t('Appearance')}
        <select
          value={data.theme}
          onChange={(e) =>
            edit(
              (_, d) => {
                if (oneOf(themes, e.target.value)) d.theme = e.target.value;
              },
              '',
              false,
            )
          }
        >
          {themes.map((theme) => (
            <option key={theme} value={theme}>
              {t(theme)}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={data.vibrate}
          onChange={() =>
            edit(
              (_, d) => {
                d.vibrate = !d.vibrate;
              },
              '',
              false,
            )
          }
        />{' '}
        {t('Vibration on supported devices')}
      </label>
      <h3>{t('Keyboard shortcuts')}</h3>
      <p>
        {t(
          'N creates a counter. Use + or − to count, F to focus and Ctrl/⌘ Z to undo. Space counts when no control is focused.',
        )}
      </p>
      <p>
        {t(
          'Drag a card to reorder. On a touch screen, drag its icon. Hold a counting button to repeat.',
        )}
      </p>
      <p>
        {t(
          'Data stays in this browser. Download a JSON backup before clearing site data or switching devices.',
        )}
      </p>
    </div>
  );
}
export function History({data, b}: PanelProps) {
  const {t, lang, name} = useLocale();
  const [from, start] = useState('');
  const [until, end] = useState('');
  const rows = data.history.filter(
    (h) =>
      h.board === b.id &&
      localDay(h.time) >= from &&
      (!until || localDay(h.time) <= until),
  );
  const days: Record<string, number> = {};
  for (const h of rows) {
    if (h.action === 'Added') {
      const day = localDay(h.time);
      days[day] = (days[day] || 0) + h.after - h.before;
    }
  }
  const values = Object.values(days);
  const dates = Object.keys(days).sort();
  let best = 0;
  let streak = 0;
  dates.forEach((date, i) => {
    streak =
      i && Date.parse(date) - Date.parse(dates[i - 1]) === 86400000
        ? streak + 1
        : 1;
    best = Math.max(best, streak);
  });
  return (
    <>
      <p>
        {name(b)} · {t('Last 1,000 changes across all boards')}
      </p>
      <div className="fields">
        <label>
          {t('From')}
          <input type="date" onChange={(e) => start(e.target.value)} />
        </label>
        <label>
          {t('Through')}
          <input type="date" onChange={(e) => end(e.target.value)} />
        </label>
      </div>
      {!rows.length ? (
        <p>{t('No activity in this period.')}</p>
      ) : (
        <>
          <h3>
            {t('Units added')} · {values.reduce((a, n) => a + n, 0)}
          </h3>
          {values.length > 0 && (
            <small>
              {t('Best day')} · {Math.max(...values)} ·{' '}
              {t('Average per active day')} ·{' '}
              {(
                values.reduce((a, n) => a + n, 0) / values.length
              ).toLocaleString(lang, {maximumFractionDigits: 1})}{' '}
              ·{t('Longest streak')} · {best} {t('days')}
            </small>
          )}
          {Object.entries(days)
            .slice(0, 7)
            .map(([day, n]) => (
              <div key={day} className="row">
                <small>{day}</small>
                <meter value={n} max={Math.max(...values)} />
                {n}
              </div>
            ))}
          <TableExport
            file="history.csv"
            label="Export history CSV"
            rows={[
              ['Time', 'Counter', 'Action', 'Before', 'After'].map(t),
              ...rows.map((h) => [
                new Date(h.time).toISOString(),
                name(h),
                t(h.action),
                h.before,
                h.after,
              ]),
            ]}
          />
          {rows.map((h, i) => (
            <p key={i}>
              <b>{name(h)}</b> · {h.before} → {h.after}
              <br />
              <small>
                {t(h.action)} · {new Date(h.time).toLocaleString(lang)}
              </small>
            </p>
          ))}
        </>
      )}
    </>
  );
}
function image(b: Board, t: (s: string) => string) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 150 + b.items.length * 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return window.alert(t('Board too large. Try CSV.'));
  ctx.fillStyle = '#faf9f5';
  ctx.fillRect(0, 0, 1080, canvas.height);
  ctx.fillStyle = '#191919';
  ctx.font = 'bold 40px sans-serif';
  ctx.fillText('Klikeraj / ' + b.name, 40, 78, 990);
  b.items.forEach((c, i) => {
    const y = 120 + i * 96;
    ctx.fillStyle = colors[c.color];
    ctx.fillRect(40, y, 1000, 86);
    ctx.fillStyle = '#191919';
    ctx.font = '32px sans-serif';
    ctx.fillText(c.name, 64, y + 54, 600);
    ctx.textAlign = 'right';
    ctx.fillText(c.value + (c.goal ? ' / ' + c.goal : ''), 1016, y + 54, 340);
    ctx.textAlign = 'left';
  });
  canvas.toBlob((blob) =>
    blob
      ? download('board.png', blob, 'image/png')
      : window.alert(t('Board too large. Try CSV.')),
  );
}
export function Files({data, b: board, edit, close, search}: PanelProps) {
  const {t, name} = useLocale();
  const b = {
    ...board,
    name: name(board),
    items: board.items.map((c) => ({...c, name: name(c)})),
  };
  const [link, share] = useState('');
  const [copied, mark] = useState(false);
  const [preview, set] = useState<Workspace | null>(null);
  const [error, fail] = useState('');
  async function read(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    set(null);
    fail('');
    if (!file) {
      return;
    }
    try {
      if (file.size > 5000000) {
        throw Error();
      }
      set(validate(JSON.parse(await file.text())));
    } catch {
      fail(t('Choose a valid Klikeraj JSON backup under 5 MB.'));
    }
  }
  function restore(replace: boolean) {
    if (!preview) return;
    if (replace) {
      if (
        !window.confirm(
          t(
            'Replace all boards? A backup of your current data will download first.',
          ),
        )
      ) {
        return;
      }
      download('before-import.json', JSON.stringify(data));
    }
    edit((_, d) => {
      if (replace) {
        Object.assign(d, preview);
        return;
      }
      const map = new Map<string, string>();
      for (const a of preview.boards) {
        const id = uid();
        map.set(a.id, id);
        const items = a.items.map((c) => ({...c, id: uid()}));
        const selected =
          items[a.items.findIndex((c) => c.id === a.selected)]?.id;
        d.boards.push({
          ...a,
          id,
          items,
          selected,
        });
      }
      d.history = [
        ...d.history,
        ...preview.history.map((h) => ({
          ...h,
          board: map.get(h.board) ?? h.board,
        })),
      ]
        .sort((a, b) => b.time - a.time)
        .slice(0, 1000);
    }, t('Backup imported'));
    search('');
    close();
  }
  return (
    <div className="options">
      <h3>{name(b)}</h3>
      <TableExport
        file="board.csv"
        label="Download CSV"
        rows={[
          [
            'Counter',
            'Value',
            'Goal',
            'Step',
            'Updated',
            'Start value',
            'Batch size',
          ].map(t),
          ...b.items.map((c) => [
            c.name,
            c.value,
            c.goal,
            c.step,
            new Date(c.updated).toISOString(),
            c.start,
            b.mode === 'Inventory' ? (c.batch ?? 10) : null,
          ]),
        ]}
      />
      <button onClick={() => image(b, t)}>{t('Save image (PNG)')}</button>
      <button
        onClick={() => {
          search('');
          close();
          setTimeout(() => window.print(), 100);
        }}
      >
        {t('Print / Save PDF')}
      </button>
      <button onClick={() => share(shareLink(b))}>
        {t('Share read-only snapshot')}
      </button>
      {link &&
        (link.length > 8000 ? (
          <p>{t('Board too large for a link. Use PNG or CSV instead.')}</p>
        ) : (
          <>
            <p>
              {t(
                'Anyone with this link can see the board title, names, values and goals. It won’t update or expire.',
              )}
            </p>
            <input
              aria-label={t('Snapshot link')}
              value={link}
              readOnly
              onFocus={(e) => e.target.select()}
            />
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  mark(true);
                } catch {
                  fail(t('Select the link and copy it manually.'));
                }
              }}
            >
              {copied ? t('Copied') : t('Copy link')}
            </button>
          </>
        ))}
      <h3>{t('All boards')}</h3>
      <button
        className="primary"
        onClick={() => download('backup.json', JSON.stringify(data, null, 2))}
      >
        {t('Download JSON backup')}
      </button>
      <label>
        {t('Import JSON backup')}
        <input type="file" accept=".json" onChange={read} />
      </label>
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <p>
            {preview.boards
              .map((a) => name(a) + ' (' + a.items.length + ')')
              .join(', ')}
          </p>
          <button onClick={() => restore(false)}>
            {t('Add as separate boards')}
          </button>
          <button className="danger" onClick={() => restore(true)}>
            {t('Replace all boards')}
          </button>
        </>
      )}
    </div>
  );
}
