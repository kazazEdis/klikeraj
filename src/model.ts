export const key = 'klikeraj-v1';
export const colors = [
  '#ffdbbf',
  '#ded9ff',
  '#c6eee1',
  '#ffedaa',
  '#ffd4df',
  '#cfe6ff',
];
export const symbols = [
  'check',
  'water',
  'book',
  'star',
  'heart',
  'hash',
  'weight',
  'bolt',
  'bars',
] as const;
export const modes = [
  'Classic',
  'Focus',
  'Workout',
  'Scoreboard',
  'Habit',
  'Inventory',
  'Countdown',
] as const;

export type Mode = (typeof modes)[number];
export type Preset = Mode | 'Attendance';
export const themes = ['System', 'Light', 'Dark'] as const;
export const schedules = ['Never', 'Daily', 'Weekly'] as const;

export interface Named {
  name: string;
  defaultName?: boolean;
}
export interface Counter extends Named {
  id: string;
  color: number;
  icon: (typeof symbols)[number];
  value: number;
  min: number;
  max: number;
  goal: number | null;
  step: number;
  reset: (typeof schedules)[number];
  updated: number;
  start?: number;
  sets?: {time: number; value: number}[];
  rest?: number;
  until?: number;
  days?: string[];
  batch?: number;
}
export interface Board extends Named {
  id: string;
  items: Counter[];
  archived: boolean;
  // Missing in original v1 backups, which open as Classic.
  mode?: Mode;
  selected?: string;
}
export interface Activity extends Named {
  time: number;
  board: string;
  before: number;
  after: number;
  action: string;
}
export interface Workspace {
  version: 1;
  active: string;
  boards: Board[];
  history: Activity[];
  theme: (typeof themes)[number];
  compact: boolean;
  vibrate: boolean;
}
export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2);
export const limit = 999999999;
export const counter = (
  name = 'Counter',
  color = 0,
  goal: number | null = null,
): Counter => ({
  id: uid(),
  name,
  color,
  icon: symbols[color],
  goal,
  value: 0,
  min: 0,
  max: limit,
  step: 1,
  reset: 'Never',
  updated: Date.now(),
});
export const board = (name: string, items: Counter[] = []): Board => ({
  id: uid(),
  name,
  items,
  archived: false,
});
export function initial(): Workspace {
  const first = board('My counters', [
    counter('Tasks', 0, 10),
    counter('Water', 1, 8),
    counter('Reading', 2, 30),
  ]);
  first.defaultName = true;
  first.items.forEach((c) => (c.defaultName = true));
  return {
    version: 1,
    boards: [first],
    active: first.id,
    history: [],
    theme: 'System',
    compact: false,
    vibrate: false,
  };
}

export function active(data: Workspace): Board {
  const board = data.boards.find((b) => b.id === data.active);
  if (!board) {
    throw new Error('Missing active board');
  }
  return board;
}
export function oneOf<T extends string>(
  choices: readonly T[],
  value: unknown,
): value is T {
  return choices.some((choice) => choice === value);
}
export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function integer(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= limit;
}
function date(time: unknown): time is number {
  return (
    typeof time === 'number' &&
    Number.isInteger(time) &&
    time > 0 &&
    time < 8640000000000000
  );
}
function named(x: Record<string, unknown>) {
  return (
    typeof x.name === 'string' &&
    x.name.trim().length > 0 &&
    x.name.length <= 60 &&
    (x.defaultName === undefined || typeof x.defaultName === 'boolean')
  );
}
function validCounter(c: unknown, mode?: Mode): c is Counter {
  if (
    !isObject(c) ||
    !named(c) ||
    typeof c.id !== 'string' ||
    !oneOf(symbols, c.icon) ||
    !integer(c.color) ||
    !colors[c.color] ||
    !date(c.updated) ||
    !oneOf(schedules, c.reset) ||
    !integer(c.min) ||
    !integer(c.max) ||
    !integer(c.value) ||
    !integer(c.step) ||
    c.step <= 0 ||
    c.min >= c.max ||
    c.value < c.min ||
    c.value > c.max ||
    !(
      c.goal === null ||
      (integer(c.goal) && c.goal > 0 && c.goal > c.min && c.goal <= c.max)
    ) ||
    !(c.start === undefined || integer(c.start)) ||
    !validExtras(c)
  ) {
    return false;
  }
  return validInMode(
    {min: c.min, max: c.max, goal: c.goal, start: c.start, reset: c.reset},
    mode,
  );
}

function validBoard(b: unknown): b is Board {
  return (
    isObject(b) &&
    named(b) &&
    typeof b.id === 'string' &&
    (b.mode === undefined || oneOf(modes, b.mode)) &&
    (b.selected === undefined || typeof b.selected === 'string') &&
    typeof b.archived === 'boolean' &&
    Array.isArray(b.items) &&
    b.items.every((c) =>
      validCounter(c, oneOf(modes, b.mode) ? b.mode : undefined),
    )
  );
}
function validActivity(h: unknown): h is Activity {
  return (
    isObject(h) &&
    named(h) &&
    date(h.time) &&
    integer(h.before) &&
    integer(h.after) &&
    typeof h.action === 'string' &&
    typeof h.board === 'string'
  );
}
function validWorkspace(d: unknown): d is Workspace {
  return (
    isObject(d) &&
    d.version === 1 &&
    typeof d.active === 'string' &&
    typeof d.compact === 'boolean' &&
    typeof d.vibrate === 'boolean' &&
    oneOf(themes, d.theme) &&
    Array.isArray(d.boards) &&
    d.boards.every(validBoard) &&
    Array.isArray(d.history) &&
    d.history.length <= 1000 &&
    d.history.every(validActivity)
  );
}
// Both local storage and uploaded JSON are untrusted until checked here.
export function validate(data: unknown): Workspace {
  if (!validWorkspace(data) || active(data).archived) {
    throw new Error('Invalid backup');
  }
  const ids = new Set<string>();
  for (const b of data.boards) {
    for (const entry of [b, ...b.items]) {
      if (!entry.id || ids.has(entry.id)) {
        throw new Error('Invalid or duplicate ID');
      }
      ids.add(entry.id);
    }
  }
  return data;
}
export function record(
  d: Workspace,
  c: Counter,
  value: number,
  action: string,
) {
  const b = d.boards.find((b) => b.items.includes(c));
  if (!b) {
    throw new Error('Counter has no board');
  }
  c.updated = Date.now();
  d.history = [
    {
      time: c.updated,
      board: b.id,
      name: c.name,
      defaultName: c.defaultName,
      before: c.value,
      after: value,
      action,
    },
    ...d.history.slice(0, 999),
  ];
  c.value = value;
  if (b.mode === 'Habit' && c.goal) {
    const today = localDay(c.updated);
    const days = (c.days || []).filter((day) => day !== today);
    if (value >= c.goal) {
      days.push(today);
    }
    c.days = days;
  }
}
export const zero = (c: Pick<Counter, 'min' | 'max'>) =>
  Math.max(c.min, Math.min(c.max, 0));
export function due(d: Workspace, now = new Date()) {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  const monday = new Date(day);
  monday.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  let changed = false;
  for (const b of d.boards) {
    if (!b.archived) {
      for (const c of b.items) {
        if (
          c.reset !== 'Never' &&
          c.updated < (c.reset === 'Daily' ? day : monday).getTime()
        ) {
          record(d, c, resetValue(b, c), c.reset + ' reset');
          changed = true;
        }
      }
    }
  }
  return changed;
}
export function csv(
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>,
) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((v) => {
            let s = String(v ?? '');
            if (typeof v === 'string' && /^\s*[=+@-]/.test(s)) {
              s = "'" + s;
            }
            return '"' + s.replaceAll('"', '""') + '"';
          })
          .join(','),
      )
      .join('\r\n')
  );
}
export function download(
  name: string,
  content: BlobPart,
  type = 'application/json',
) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], {type}));
  link.download = 'klikeraj-' + name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
export function localDay(time: number | Date = Date.now()) {
  const d = new Date(time);
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
export function preset(mode: Preset) {
  type Row = [string, number?, Counter['icon']?];
  const templates: Record<Preset, Row[]> = {
    Classic: [['Tally']],
    Focus: [['Tally']],
    Workout: [
      ['Push-ups', 12, 'weight'],
      ['Squats', 20, 'bolt'],
      ['Pull-ups', 8, 'bars'],
    ],
    Scoreboard: [['Team A'], ['Team B']],
    Habit: [
      ['Water', 8, 'water'],
      ['Reading', 20, 'book'],
    ],
    Inventory: [['Items']],
    Countdown: [['Remaining']],
    Attendance: [['Arrivals'], ['Departures']],
  };
  const rows = templates[mode];
  const b = board(
    mode,
    rows.map(([name, goal, icon], i) => {
      const c = {...counter(name, i, goal), defaultName: true};
      if (icon) {
        c.icon = icon;
      }
      if (mode === 'Habit') {
        c.reset = 'Daily';
      }
      if (mode === 'Countdown') {
        c.start = 10;
        c.value = 10;
      }
      return c;
    }),
  );
  b.defaultName = true;
  b.mode = mode === 'Attendance' ? 'Classic' : mode;
  return b;
}
export function validInMode(
  c: Pick<Counter, 'min' | 'max' | 'start' | 'reset' | 'goal'>,
  mode?: Mode,
) {
  if (mode === 'Countdown') {
    return c.min === 0 && integer(c.start) && c.start > 0 && c.start <= c.max;
  }
  if (mode === 'Workout') {
    return c.min === 0;
  }
  if (mode === 'Habit') {
    return c.reset === 'Daily' && !!c.goal && c.min === 0;
  }
  return true;
}
function validExtras(c: Record<string, unknown>) {
  return (
    (c.sets === undefined ||
      (Array.isArray(c.sets) &&
        c.sets.every(
          (x) => isObject(x) && integer(x.value) && x.value > 0 && date(x.time),
        ))) &&
    (c.days === undefined ||
      (Array.isArray(c.days) &&
        c.days.every(
          (day) => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day),
        ))) &&
    (c.rest === undefined ||
      (integer(c.rest) && c.rest >= 0 && c.rest <= 3600)) &&
    (c.until === undefined || date(c.until)) &&
    (c.batch === undefined || (integer(c.batch) && c.batch > 0))
  );
}
export const resetValue = (b: Board, c: Counter) =>
  b.mode === 'Countdown' ? (c.start ?? zero(c)) : zero(c);
export function finishSet(d: Workspace, c: Counter) {
  if (c.value <= 0) {
    return false;
  }
  const time = Date.now();
  c.sets = [...(c.sets || []), {time, value: c.value}];
  if (c.rest === 0) {
    delete c.until;
  } else {
    c.until = time + (c.rest ?? 60) * 1000;
  }
  record(d, c, 0, 'Set finished');
}
// Revisiting a mode must not replace the board or restart a workout.
export function switchMode(d: Workspace, mode: Mode) {
  const existing = d.boards.find(
    (b) => !b.archived && (b.mode || 'Classic') === mode,
  );
  const b = existing || preset(mode);
  if (!existing) {
    d.boards.push(b);
  }
  d.active = b.id;
  return b;
}
