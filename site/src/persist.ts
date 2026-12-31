let asked = false;
// Ask the browser not to evict records when the disk fills up. Call only after
// saving a record, because some browsers show a permission prompt.
export function keepStorage() {
  if (asked) return;
  asked = true;
  try {
    navigator.storage?.persist?.().catch(() => {});
  } catch {
    // Persistence is optional.
  }
}
