import {cleanup, render, screen} from '@testing-library/react';
import {afterEach, expect, test, vi} from 'vitest';

vi.mock('idb-keyval', () => ({get: async () => undefined}));
afterEach(() => {
  cleanup();
  vi.resetModules();
  vi.unstubAllEnvs();
  localStorage.clear();
});
async function visit(path: string) {
  vi.resetModules();
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '123-test.apps.googleusercontent.com');
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  history.replaceState(null, '', path);
  const {driveOffered} = await import('./gate');
  if (!driveOffered) return false;
  const {default: Account} = await import('./Account');
  render(<Account />);
  return true;
}
test('the login address opens the dialog once, and the button stays', async () => {
  expect(await visit('/ledgers/')).toBe(false);
  expect(await visit('/ledgers/?drive')).toBe(true);
  expect(screen.getByRole('dialog').textContent).toContain(
    'We do not get your data.',
  );
  expect(location.search).toBe('');
  cleanup();
  expect(await visit('/ledgers/')).toBe(true);
  expect(screen.getByRole('button', {name: 'Log in'})).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
});
