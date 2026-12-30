export const key = "klikeraj-v1";
export const colors = [
  "#ffdbbf",
  "#ded9ff",
  "#c6eee1",
  "#ffedaa",
  "#ffd4df",
  "#cfe6ff",
];
export const symbols = ["check", "water", "book", "star", "heart", "hash"];
export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2);
export const limit = 999999999;
export const counter = (name = "Counter", color = 0, goal = null) => ({
  id: uid(),
  name,
  color,
  icon: symbols[color],
  goal,
  value: 0,
  min: 0,
  max: limit,
  step: 1,
  reset: "Never",
  updated: Date.now(),
});
export const board = (name, items = []) => ({
  id: uid(),
  name,
  items,
  archived: false,
});
export function initial() {
  const first = board("My counters", [
    counter("Tasks", 0, 10),
    counter("Water", 1, 8),
    counter("Reading", 2, 30),
  ]);
  return {
    version: 1,
    boards: [first],
    active: first.id,
    history: [],
    theme: "System",
    compact: false,
    vibrate: false,
  };
}
export const active = (d) => d.boards.find((b) => b.id === d.active);
export const number = (n) => Number.isInteger(n) && Math.abs(n) <= limit;
const named = (x) =>
  typeof x.name === "string" && x.name.trim() && x.name.length <= 60;
const date = (t) => Number.isInteger(t) && t > 0 && t < 8640000000000000;
export function validate(data) {
  const ids = new Set();
  function unique(x) {
    if (!named(x) || typeof x.id !== "string" || !x.id || ids.has(x.id))
      return false;
    ids.add(x.id);
    return true;
  }
  if (
    data.version !== 1 ||
    typeof data.compact !== "boolean" ||
    typeof data.vibrate !== "boolean" ||
    !["System", "Light", "Dark"].includes(data.theme) ||
    !Array.isArray(data.boards) ||
    !active(data) ||
    active(data).archived ||
    !data.boards.every(
      (b) =>
        unique(b) &&
        typeof b.archived === "boolean" &&
        Array.isArray(b.items) &&
        b.items.every(
          (c) =>
            unique(c) &&
            symbols.includes(c.icon) &&
            Number.isInteger(c.color) &&
            colors[c.color] &&
            date(c.updated) &&
            [c.min, c.max, c.step, c.value].every(number) &&
            c.step > 0 &&
            c.min <= c.value &&
            c.value <= c.max &&
            c.min < c.max &&
            (c.goal === null ||
              (number(c.goal) &&
                c.goal > 0 &&
                c.goal > c.min &&
                c.goal <= c.max)) &&
            ["Never", "Daily", "Weekly"].includes(c.reset),
        ),
    ) ||
    !Array.isArray(data.history) ||
    data.history.length > 1000 ||
    !data.history.every(
      (h) =>
        date(h.time) &&
        named(h) &&
        number(h.before) &&
        number(h.after) &&
        typeof h.action === "string" &&
        typeof h.board === "string",
    )
  )
    throw Error("Invalid backup");
  return data;
}
export function record(d, c, value, action) {
  const b = d.boards.find((b) => b.items.includes(c));
  c.updated = Date.now();
  d.history = [
    {
      time: c.updated,
      board: b.id,
      name: c.name,
      before: c.value,
      after: value,
      action,
    },
    ...d.history.slice(0, 999),
  ];
  c.value = value;
}
export const zero = (c) => Math.max(c.min, Math.min(c.max, 0));
export function due(d, now = new Date()) {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  const monday = new Date(day);
  monday.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  let changed = false;
  for (const b of d.boards)
    if (!b.archived)
      for (const c of b.items) {
        if (
          c.reset !== "Never" &&
          c.updated < (c.reset === "Daily" ? day : monday)
        ) {
          record(d, c, zero(c), c.reset + " reset");
          changed = true;
        }
      }
  return changed;
}
export function csv(rows) {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((v) => {
            let s = String(v ?? "");
            if (typeof v === "string" && /^\s*[=+@-]/.test(s)) s = "'" + s;
            return '"' + s.replaceAll('"', '""') + '"';
          })
          .join(","),
      )
      .join("\r\n")
  );
}
export function download(name, content, type = "application/json") {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = "klikeraj-" + name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
