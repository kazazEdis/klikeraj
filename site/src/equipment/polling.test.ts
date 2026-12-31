import {afterEach, expect, it, vi} from 'vitest';
import {refreshOnAction} from './polling';

function visibility(hidden: boolean) {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  document.dispatchEvent(new Event('visibilitychange'));
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('makes no idle requests and coalesces actions', async () => {
  vi.useFakeTimers();
  visibility(false);
  const check = vi.fn(async () => {});
  const stop = refreshOnAction(check);
  await vi.advanceTimersByTimeAsync(3600000);
  expect(check).not.toHaveBeenCalled();
  for (const event of ['click', 'change', 'input'])
    window.dispatchEvent(new Event(event));
  await vi.advanceTimersByTimeAsync(300);
  expect(check).toHaveBeenCalledOnce();
  window.dispatchEvent(new Event('click'));
  await vi.advanceTimersByTimeAsync(3600000);
  expect(check).toHaveBeenCalledOnce();
  window.dispatchEvent(new Event('input'));
  await vi.advanceTimersByTimeAsync(300);
  expect(check).toHaveBeenCalledTimes(2);
  stop();
});

it('sends pending changes once without starting a loop', async () => {
  vi.useFakeTimers();
  visibility(false);
  const check = vi.fn(async () => {});
  const stop = refreshOnAction(check, true);
  await vi.advanceTimersByTimeAsync(3600000);
  expect(check).toHaveBeenCalledOnce();
  stop();
});

it('cancels pending work when hidden and refreshes once on return', async () => {
  vi.useFakeTimers();
  visibility(false);
  const check = vi.fn(async () => {});
  const stop = refreshOnAction(check);
  window.dispatchEvent(new Event('click'));
  visibility(true);
  window.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(60000);
  expect(check).not.toHaveBeenCalled();
  visibility(false);
  await vi.advanceTimersByTimeAsync(10);
  window.dispatchEvent(new Event('focus'));
  await vi.advanceTimersByTimeAsync(60000);
  expect(check).toHaveBeenCalledOnce();
  stop();
  window.dispatchEvent(new Event('click'));
  await vi.advanceTimersByTimeAsync(60000);
  expect(check).toHaveBeenCalledOnce();
});

it('queues one return check when the previous check is still running', async () => {
  vi.useFakeTimers();
  visibility(true);
  let finish!: () => void;
  const check = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const stop = refreshOnAction(check);
  await vi.advanceTimersByTimeAsync(60000);
  expect(check).not.toHaveBeenCalled();
  visibility(false);
  visibility(true);
  visibility(false);
  expect(check).toHaveBeenCalledOnce();
  finish();
  await vi.advanceTimersByTimeAsync(1);
  expect(check).toHaveBeenCalledTimes(2);
  stop();
  finish();
});

it('waits offline and checks immediately on reconnect', async () => {
  vi.useFakeTimers();
  visibility(false);
  const check = vi.fn(async () => {});
  const stop = refreshOnAction(check);
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  window.dispatchEvent(new Event('offline'));
  await vi.advanceTimersByTimeAsync(60000);
  expect(check).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  window.dispatchEvent(new Event('online'));
  expect(check).toHaveBeenCalledOnce();
  stop();
});
