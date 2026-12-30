import {afterEach, expect, it, vi} from 'vitest';
import {pollWhileVisible} from './polling';

function visibility(hidden: boolean) {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  document.dispatchEvent(new Event('visibilitychange'));
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it.each([20000, 30000])(
  'pauses the %i ms loop and checks once on return',
  async (interval) => {
    vi.useFakeTimers();
    visibility(false);
    const check = vi.fn(async () => {});
    const stop = pollWhileVisible(check, interval, 600);
    visibility(true);
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(120000);
    expect(check).not.toHaveBeenCalled();
    visibility(false);
    expect(check).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(10);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(interval - 11);
    expect(check).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(check).toHaveBeenCalledTimes(2);
    stop();
    visibility(true);
    visibility(false);
    await vi.advanceTimersByTimeAsync(interval);
    expect(check).toHaveBeenCalledTimes(2);
  },
);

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
  const stop = pollWhileVisible(check, 20000);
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
