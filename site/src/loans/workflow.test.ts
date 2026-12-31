// @vitest-environment node
import {expect, test} from 'vitest';
import {
  preset,
  revise,
  templates,
  validStages,
  type Book,
  type Template,
} from './workflow';
import hr from '../hr.json';
const {fields, stages} = preset('Inventory & logistics', (x) => x);
const book: Book = {revision: 0, fields, stages, entries: []};
const row = {id: 'a', stage: stages[0].id, values: {name: 'Box'}};
test('workflow blocks skipping steps and disconnected statuses', () => {
  expect(validStages(stages, [])).toBe(true);
  expect(
    validStages(
      stages.map((x) => ({...x, next: []})),
      [],
    ),
  ).toBe(false);
  expect(() => revise(book, {...row, stage: stages[1].id})).toThrow();
  expect(() =>
    revise(revise(book, row), {...row, stage: stages[2].id}),
  ).toThrow();
});
test('restricted steps require approval and proof', () => {
  const secure = {
    ...book,
    stages: [
      {...stages[0], restricted: true, photo: true, note: true, confirm: true},
    ],
  };
  expect(() => revise(secure, row)).toThrow('Approval');
  expect(() => revise(secure, row, true)).toThrow('evidence');
  expect(
    revise(secure, {...row, note: 'ok', photo: 'image', confirmed: true}, true)
      .entries,
  ).toHaveLength(1);
});
test('close old versions at the next start even within one millisecond', () => {
  const first = revise(book, row, false, 10);
  const second = revise(first, {...row, stage: stages[1].id}, false, 10);
  expect(second.history?.[0].until).toBe(second.entries[0].from);
  expect(second.history?.[0].label).toBe('Received');
  expect(second.entries[0].label).toBe('Stored');
  expect(second.entries[0].from).not.toBe(first.entries[0].from);
});
test('every template is ready to use and translated', () => {
  for (const type of Object.keys(templates) as Template[]) {
    if (type === 'Custom') continue;
    const labels: string[] = [type];
    const made = preset(type, (x) => {
      labels.push(x);
      return x;
    });
    const names = made.fields.map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
    expect(made.fields.some((f) => f.required)).toBe(true);
    expect(validStages(made.stages, [])).toBe(true);
    expect(labels.filter((x) => !Object.hasOwn(hr, x))).toEqual([]);
  }
});
