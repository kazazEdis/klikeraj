import {beforeEach, expect, test} from 'vitest';
import {Languages} from './locale';
import {fireEvent, render, screen} from '@testing-library/react';
import App from './App';
import {key, validate} from './model';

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
