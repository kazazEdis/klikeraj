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

it.each([600, 5000])(
  'pauses the %i ms loop and checks once on return',
  async (initialDelay) => {
    vi.useFakeTimers();
    visibility(false);
    const check = vi.fn(async () => {});
    const stop = pollWhileVisible(check, initialDelay);
    visibility(true);
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(120000);
    expect(check).not.toHaveBeenCalled();
    visibility(false);
    expect(check).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(10);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(5000 - 11);
    expect(check).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(check).toHaveBeenCalledTimes(2);
    stop();
    visibility(true);
    visibility(false);
    await vi.advanceTimersByTimeAsync(initialDelay);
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
  const stop = pollWhileVisible(check);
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

it('backs off after inactivity and never postpones a check during input', async () => {
  vi.useFakeTimers();
  visibility(false);
  const check = vi.fn(async () => {});
  const stop = pollWhileVisible(check);
  await vi.advanceTimersByTimeAsync(59999);
  expect(check).toHaveBeenCalledTimes(6);
  await vi.advanceTimersByTimeAsync(1);
  expect(check).toHaveBeenCalledTimes(7);
  window.dispatchEvent(new Event('pointerdown'));
  await vi.advanceTimersByTimeAsync(4000);
  window.dispatchEvent(new Event('keydown'));
  await vi.advanceTimersByTimeAsync(1000);
  expect(check).toHaveBeenCalledTimes(8);
  stop();
});

it('waits offline and checks immediately on reconnect', async () => {
  vi.useFakeTimers();
  visibility(false);
  const check = vi.fn(async () => {});
  const stop = pollWhileVisible(check);
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  window.dispatchEvent(new Event('offline'));
  await vi.advanceTimersByTimeAsync(60000);
  expect(check).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  window.dispatchEvent(new Event('online'));
  expect(check).toHaveBeenCalledOnce();
  stop();
});
