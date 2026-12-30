// A tab switch can deliver visibilitychange and focus together. Use a single
// timer and serialize checks, including a return during an outstanding request.
export function pollWhileVisible(
  check: () => Promise<unknown>,
  interval: number,
  initialDelay = interval,
) {
  let timer: number | undefined;
  let stopped = false;
  let running = false;
  let queued = false;
  let resumed = -Infinity;

  function schedule(delay: number) {
    window.clearTimeout(timer);
    if (!stopped && !document.hidden) timer = window.setTimeout(run, delay);
  }
  async function run() {
    window.clearTimeout(timer);
    if (stopped || document.hidden) return;
    if (running) {
      queued = true;
      return;
    }
    running = true;
    try {
      await check();
    } finally {
      running = false;
      schedule(queued ? 0 : interval);
      queued = false;
    }
  }
  function visibility() {
    window.clearTimeout(timer);
    queued = false;
    if (document.hidden) return;
    resumed = performance.now();
    void run();
  }
  function focus() {
    if (performance.now() - resumed > 500 && !running) void run();
  }
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('focus', focus);
  window.addEventListener('online', run);
  schedule(initialDelay);
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('focus', focus);
    window.removeEventListener('online', run);
  };
}
