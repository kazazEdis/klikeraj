import {beforeAll, beforeEach, expect, test} from 'vitest';
import {Languages, loadLanguage} from './locale';
import {fireEvent, render, screen} from '@testing-library/react';
import App from './App';
import {active, key, validate, type Workspace} from './model';

beforeAll(() => loadLanguage('hr'));

beforeEach(() => {
  localStorage.clear();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', {name}));
test('counts survive a remount and undo restores a deleted counter', () => {
  const {unmount} = render(<App />);
  click('Increase Tasks');
  unmount();
  render(<App />);
  expect(screen.getByLabelText('Set value for Tasks').textContent).toBe('1');
  click('Options for Tasks');
  click('Delete counter');
  expect(screen.queryByLabelText('Increase Tasks')).toBeNull();
  fireEvent.keyDown(document.body, {key: 'z', ctrlKey: true});
  expect(screen.getByLabelText('Set value for Tasks').textContent).toBe('1');
});
test('keeps damaged storage intact and warns about temporary edits', () => {
  localStorage.setItem(key, 'broken');
  render(<App />);
  click('Increase Water');
  expect(screen.getByRole('alert').textContent).toContain('temporary');
  expect(localStorage.getItem(key)).toBe('broken');
});
test('prevents silently overwriting changes in another tab', () => {
  render(<App />);
  localStorage.setItem(key, 'other');
  click('Increase Tasks');
  expect(screen.getByRole('alert').textContent).toContain('Another tab');
  expect(localStorage.getItem(key)).toBe('other');
});

test('Croatian and dark mode survive undo and a fresh mount', () => {
  const {unmount} = render(
    <Languages>
      <App />
    </Languages>,
  );
  click('Increase Tasks');
  click('Use dark mode');
  fireEvent.change(screen.getByLabelText('Language'), {target: {value: 'hr'}});
  click('Poništi');
  expect(
    screen.getByLabelText('Postavi vrijednost za Zadaci').textContent,
  ).toBe('0');
  unmount();
  render(
    <Languages>
      <App />
    </Languages>,
  );
  expect(screen.getByLabelText<HTMLSelectElement>('Jezik').value).toBe('hr');
  expect(document.documentElement.dataset.theme).toBe('Dark');
  fireEvent.change(screen.getByLabelText('Jezik'), {target: {value: 'en'}});
});

test('finish a set, undo and resume the selected exercise', () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText('Mode'), {target: {value: 'Workout'}});
  fireEvent.click(screen.getByText('Squats', {selector: '.switcher span'}));
  click('Count');
  click('Finish set');
  expect(screen.getByText('Set 02')).toBeTruthy();
  fireEvent.keyDown(document.body, {key: 'z', ctrlKey: true});
  expect(screen.getByText('Set 01')).toBeTruthy();
  expect(
    validate(JSON.parse(localStorage.getItem(key) ?? 'null')).boards[1].items[1]
      .value,
  ).toBe(1);
});

const stored = () => validate(JSON.parse(localStorage.getItem(key) ?? ''));
// Save as another tab would, with or without the event reaching this one.
function otherTab(change: (data: Workspace) => void, event = true) {
  const data = stored();
  change(data);
  localStorage.setItem(key, JSON.stringify(data));
  if (event) fireEvent(window, new StorageEvent('storage', {key}));
}
const valueOf = (name: string) =>
  screen.getByLabelText('Set value for ' + name).textContent;

test('counts from two tabs add up', () => {
  render(<App />);
  click('Increase Tasks');
  otherTab((d) => (active(d).items[0].value = 5));
  expect(valueOf('Tasks')).toBe('5');
  click('Increase Tasks');
  // A frozen tab can miss the event and must catch up before saving.
  otherTab((d) => (active(d).items[0].value += 10), false);
  click('Increase Tasks');
  expect(valueOf('Tasks')).toBe('17');
  expect(active(stored()).items[0].value).toBe(17);
  expect(screen.queryByRole('alert')).toBeNull();
});
test('undo never discards work from another tab', () => {
  render(<App />);
  click('Increase Tasks');
  otherTab((d) => (active(d).items[1].value = 3), false);
  fireEvent.keyDown(document.body, {key: 'z', ctrlKey: true});
  expect(active(stored()).items.map((c) => c.value)).toEqual([1, 3, 0]);
});
test('each tab stays on its own board', () => {
  render(<App />);
  click('Increase Tasks');
  otherTab((d) => {
    d.boards.push({id: 'b2', name: 'Second', items: [], archived: false});
    d.active = 'b2';
  });
  expect(valueOf('Tasks')).toBe('1');
});
test('renaming keeps a count made in another tab', () => {
  render(<App />);
  click('Increase Tasks');
  click('Tasks');
  otherTab((d) => (active(d).items[0].value = 8));
  fireEvent.change(screen.getByLabelText('Counter name'), {
    target: {value: 'Jobs'},
  });
  click('Save changes');
  expect(active(stored()).items[0]).toMatchObject({name: 'Jobs', value: 8});
});
test('closes the form of a counter deleted in another tab', () => {
  render(<App />);
  click('Increase Tasks');
  click('Tasks');
  otherTab((d) => active(d).items.shift());
  expect(screen.queryByLabelText('Counter name')).toBeNull();
  expect(active(stored()).items).toHaveLength(2);
});
test('arrow keys on a counter icon change its place', () => {
  render(<App />);
  const handle = screen.getByRole('button', {name: 'Reorder Tasks'});
  fireEvent.keyDown(handle, {key: 'ArrowRight'});
  const names = () => active(stored()).items.map((c) => c.name);
  expect(names()).toEqual(['Water', 'Tasks', 'Reading']);
  click('Undo');
  expect(names()).toEqual(['Tasks', 'Water', 'Reading']);
});
test('dropping a card moves it without pressing its button', () => {
  render(<App />);
  const cards = [...document.querySelectorAll<HTMLElement>('[data-sort]')];
  cards.forEach((card, i) => {
    card.getBoundingClientRect = () => {
      const moved = /translate\((-?\d+)/.exec(card.style.transform)?.[1];
      return new DOMRect(i * 100 + Number(moved ?? 0), 0, 90, 90);
    };
  });
  document.elementFromPoint = () => null;
  const on = screen.getByRole('button', {name: 'Tasks'});
  const at = (type: string, clientX: number) =>
    fireEvent(
      on,
      Object.assign(new MouseEvent(type, {bubbles: true, clientX}), {
        pointerId: 1,
        pointerType: 'mouse',
      }),
    );
  at('pointerdown', 40);
  at('pointermove', 110);
  at('pointerup', 110);
  fireEvent.click(on);
  expect(active(stored()).items.map((c) => c.name)).toEqual([
    'Water',
    'Tasks',
    'Reading',
  ]);
  expect(screen.queryByRole('dialog')).toBeNull();
});
