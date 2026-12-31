import {expect, test} from 'vitest';
import {
  finishSet,
  localDay,
  modes,
  resetValue,
  switchMode,
  initial,
  active,
  record,
  validate,
  csv,
  due,
  zero,
} from './model';
test('round-trips JSON with history', () => {
  const d = initial();
  record(d, active(d).items[0], 4, 'Added');
  expect(validate(JSON.parse(JSON.stringify(d)))).toEqual(d);
  expect(d.history[0].before).toBe(0);
});
test('rejects invalid counts, missing boards and duplicate identifiers', () => {
  const d = initial();
  const c = active(d).items[0];
  c.value = -1;
  expect(() => validate(d)).toThrow();
  c.value = 1;
  active(d).items.push(c);
  expect(() => validate(d)).toThrow();
  expect(() => validate({...initial(), active: 'missing'})).toThrow();
});
test('resets weekly on Monday only once', () => {
  const d = initial();
  const c = active(d).items[0];
  c.value = 12;
  c.reset = 'Weekly';
  c.updated = new Date(2023, 0, 1).getTime();
  expect(due(d, new Date(2023, 0, 2))).toBe(true);
  expect(c.value).toBe(0);
  expect(due(d, new Date(2023, 0, 2))).toBe(false);
  expect(d.history).toHaveLength(1);
});
test('reset respects positive lower bounds and negative upper bounds', () => {
  expect(zero({min: 3, max: 9})).toBe(3);
  expect(zero({min: -5, max: -1})).toBe(-1);
});
test('escapes spreadsheet formulas and quotation marks', () => {
  expect(csv([['=123', 'a"b', -5]])).toBe('\uFEFF"\'=123","a""b","-5"');
});

test('legacy boards and backups work with each mode', () => {
  const d = initial();
  const old = active(d);
  delete old.defaultName;
  for (const c of old.items) {
    delete c.defaultName;
  }
  old.items[0].name = 'Moj zadatak';
  old.items[0].value = 3;
  for (const mode of modes) {
    switchMode(d, mode);
    expect(active(d).mode || 'Classic').toBe(mode);
  }
  switchMode(d, 'Classic');
  const restored = validate(JSON.parse(JSON.stringify(d)));
  expect(restored.boards).toHaveLength(7);
  expect(active(restored)).toEqual(old);
});

test('workout log, rest deadline and zero-count protection', () => {
  const d = initial();
  const c = switchMode(d, 'Workout').items[0];
  expect(finishSet(d, c)).toBe(false);
  c.value = 6;
  c.rest = 30;
  finishSet(d, c);
  expect(c.value).toBe(0);
  if (!c.sets || !c.until) throw Error();
  expect(c.sets[0].value).toBe(6);
  expect(c.until - c.sets[0].time).toBe(30000);
  expect(validate(d)).toBe(d);
  c.sets[0].value = -1;
  expect(() => validate(d)).toThrow();
});

test('correcting a habit changes only today’s goal', () => {
  const d = initial();
  const c = switchMode(d, 'Habit').items[0];
  if (!c.goal) throw Error();
  c.days = ['2001-01-01'];
  record(d, c, c.goal, 'Added');
  expect(c.days).toEqual(['2001-01-01', localDay()]);
  record(d, c, c.goal - 1, 'Subtracted');
  expect(c.days).toEqual(['2001-01-01']);
});

test('countdown restores its custom start and rejects an invalid start', () => {
  const d = initial();
  const b = switchMode(d, 'Countdown');
  const c = b.items[0];
  c.start = 37;
  c.value = 0;
  expect(resetValue(b, c)).toBe(37);
  c.start = 0;
  expect(() => validate(d)).toThrow();
});
