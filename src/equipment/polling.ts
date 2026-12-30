// React handles edits and manual refresh directly. Delay other interactions
// until after click handlers so opening a dialog can cancel the pending check.
export function refreshOnAction(
  check: () => Promise<unknown>,
  pendingSave = false,
) {
  let timer: number | undefined;
  let stopped = false;
  let running = false;
  let queued = false;
  let lastCheck = -Infinity;

  function available() {
    return !stopped && !document.hidden && navigator.onLine;
  }
  async function run() {
    window.clearTimeout(timer);
    if (!available()) return;
    if (running) {
      queued = true;
      return;
    }
    lastCheck = performance.now();
    running = true;
    try {
      await check();
    } finally {
      running = false;
      if (queued && available()) timer = window.setTimeout(run, 0);
      queued = false;
    }
  }
  function resume() {
    window.clearTimeout(timer);
    queued = false;
    if (available()) void run();
  }
  function focus() {
    if (!running && performance.now() - lastCheck > 500) void run();
  }
  function action() {
    if (!available() || running || performance.now() - lastCheck < 5000) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(run, 300);
  }
  const events = ['click', 'input', 'change'];
  for (const event of events) window.addEventListener(event, action);
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('focus', focus);
  window.addEventListener('online', resume);
  window.addEventListener('offline', resume);
  if (pendingSave && available()) timer = window.setTimeout(run, 600);
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    for (const event of events) window.removeEventListener(event, action);
    document.removeEventListener('visibilitychange', resume);
    window.removeEventListener('focus', focus);
    window.removeEventListener('online', resume);
    window.removeEventListener('offline', resume);
  };
}
