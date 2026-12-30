const activeDelay = 5000;
const idleDelay = 30000;
const idleAfter = 30000;
const activityEvents = ['pointerdown', 'keydown', 'scroll'];

// A tab switch can deliver visibilitychange and focus together. Use a single
// timer and serialize checks, including a return during an outstanding request.
export function pollWhileVisible(
  check: () => Promise<unknown>,
  initialDelay = activeDelay,
) {
  let timer: number | undefined;
  let stopped = false;
  let running = false;
  let queued = false;
  let resumed = -Infinity;

  let lastActivity = performance.now();
  let due = Infinity;

  function available() {
    return !stopped && !document.hidden && navigator.onLine;
  }
  function activity() {
    if (!available()) return;
    lastActivity = performance.now();
    if (!running && due > lastActivity + activeDelay) schedule(activeDelay);
  }
  function schedule(delay: number) {
    window.clearTimeout(timer);
    due = performance.now() + delay;
    if (available()) timer = window.setTimeout(run, delay);
  }
  async function run() {
    window.clearTimeout(timer);
    if (!available()) return;
    if (running) {
      queued = true;
      return;
    }
    running = true;
    try {
      await check();
    } finally {
      running = false;
      const idle = performance.now() - lastActivity >= idleAfter;
      schedule(queued ? 0 : idle ? idleDelay : activeDelay);
      queued = false;
    }
  }
  function visibility() {
    window.clearTimeout(timer);
    queued = false;
    if (!available()) return;
    resumed = performance.now();
    lastActivity = resumed;
    void run();
  }
  function focus() {
    if (!running && performance.now() - resumed > 500) visibility();
  }
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('focus', focus);
  window.addEventListener('online', visibility);
  window.addEventListener('offline', visibility);
  for (const event of activityEvents)
    window.addEventListener(event, activity, true);
  schedule(initialDelay);
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('focus', focus);
    window.removeEventListener('online', visibility);
    window.removeEventListener('offline', visibility);
    for (const event of activityEvents)
      window.removeEventListener(event, activity, true);
  };
}
