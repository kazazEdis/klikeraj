import { shareLink } from "./Share";
import { useState } from "react";
import Icon from "./Icon";
import {
  counter,
  board,
  limit,
  colors,
  symbols,
  record,
  uid,
  validate,
  download,
  csv,
} from "./model";
export function Editor({ b, data, item, panel, edit, close, search }) {
  const [x, set] = useState(() => item || counter("", b.items.length % 6));
  const [target, to] = useState(b.id),
    [error, fail] = useState("");
  const only = panel === "Set value";
  function submit(e) {
    e.preventDefault();
    const updated = {
      ...x,
      name: x.name.trim(),
      goal: x.goal === "" ? null : x.goal,
    };
    if (!updated.name) return fail("Choose a name.");
    if (x.min >= x.max || x.value < x.min || x.value > x.max)
      return fail(
        "Maximum must exceed minimum. Keep the count within both bounds.",
      );
    if (
      updated.goal !== null &&
      (updated.goal <= x.min || updated.goal > x.max)
    )
      return fail("Choose a goal above minimum and at or below maximum.");
    edit(
      (a, d) => {
        if (item) {
          const i = a.items.findIndex((y) => y.id === item.id),
            old = a.items[i];
          if (old.value !== x.value) record(d, old, x.value, "Edited");
          a.items.splice(i, 1);
          if (a.id === target) {
            a.items.splice(i, 0, { ...updated, updated: Date.now() });
            return;
          }
        }
        d.boards
          .find((y) => y.id === target)
          .items.push({ ...updated, updated: Date.now() });
      },
      item ? "Changes saved" : "Counter created",
    );
    search("");
    close();
  }
  const field = (key, label, min = -limit) => (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={limit}
        required={key !== "goal"}
        placeholder="Optional"
        value={x[key] ?? ""}
        onFocus={(e) => e.target.select()}
        onChange={(e) =>
          set({
            ...x,
            [key]: e.target.value === "" ? "" : Number(e.target.value),
          })
        }
      />
    </label>
  );
  return (
    <form onSubmit={submit}>
      {!only && (
        <label>
          Counter name
          <input
            required
            maxLength={60}
            placeholder="What are you counting?"
            value={x.name}
            onChange={(e) => set({ ...x, name: e.target.value })}
          />
        </label>
      )}
      <div className="fields">
        {field("value", "Count")}
        {!only && field("goal", "Goal", 1)}
      </div>
      {!only && (
        <>
          <div className="fields">
            {field("step", "Step", 1)}
            <label>
              Auto reset
              <select
                value={x.reset}
                onChange={(e) => set({ ...x, reset: e.target.value })}
              >
                {["Never", "Daily", "Weekly"].map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
          </div>
          {x.reset !== "Never" && (
            <small>
              Resets at local midnight{" "}
              {x.reset === "Weekly" ? "on Mondays" : ""} or when reopened.
            </small>
          )}
          <div className="fields">
            {field("min", "Minimum")}
            {field("max", "Maximum")}
          </div>
          {data.boards.length > 1 && (
            <label>
              Board
              <select value={target} onChange={(e) => to(e.target.value)}>
                {data.boards
                  .filter((a) => !a.archived)
                  .map((a) => (
                    <option value={a.id} key={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <div className="row palette">
            {colors.map((color, i) => (
              <button
                type="button"
                aria-label={"Color " + (i + 1)}
                key={i}
                style={{ background: color }}
                aria-pressed={i === x.color}
                onClick={() => set({ ...x, color: i })}
              />
            ))}
          </div>
          <div className="row palette">
            {symbols.map((icon) => (
              <button
                type="button"
                key={icon}
                aria-label={icon}
                aria-pressed={x.icon === icon}
                onClick={() => set({ ...x, icon })}
              >
                <Icon name={icon} />
              </button>
            ))}
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="primary">
        {item ? "Save changes" : "Create counter"}
      </button>
    </form>
  );
}
export function Boards({ b, data, edit, search, close }) {
  const preset = ["Fitness", "Attendance", "Scoreboard"].find(
    (t) => window.location.hash === "#template-" + t,
  );
  const [template, choose] = useState(preset || "Blank");
  function switchTo(id) {
    edit(
      (_, d) => {
        d.active = id;
      },
      "",
      false,
    );
    search("");
    close();
  }
  function create(e) {
    e.preventDefault();
    const name = e.target.elements.title.value.trim();
    if (!name) return;
    const items = {
      Blank: [],
      Scoreboard: [counter("Team A", 0), counter("Team B", 1)],
      Attendance: [counter("Arrivals"), counter("Departures", 2)],
      Fitness: [counter("Reps", 3, 12), counter("Sets", 4, 3)],
      Copy: b.items.map((c) => ({ ...c, id: uid() })),
    }[template];
    const a = board(name, items);
    edit((_, d) => {
      d.boards.push(a);
      d.active = a.id;
    }, "Board created");
    search("");
    close();
  }
  return (
    <>
      {data.boards.map((a) => (
        <div key={a.id} className="row">
          <button disabled={a.archived} onClick={() => switchTo(a.id)}>
            {a === b ? "✓ " : ""}
            {a.name}
          </button>
          {a !== b && (
            <button
              onClick={() =>
                edit((_, d) => {
                  d.boards.find((x) => x.id === a.id).archived = !a.archived;
                }, "Board updated")
              }
            >
              {a.archived ? "Restore" : "Archive"}
            </button>
          )}
        </div>
      ))}
      <form
        key={b.id}
        onSubmit={(e) => {
          e.preventDefault();
          const name = e.target.elements.title.value.trim();
          if (name) {
            edit((a) => {
              a.name = name;
            }, "Board renamed");
            close();
          }
        }}
      >
        <label>
          Current board
          <input name="title" defaultValue={b.name} required maxLength={60} />
        </label>
        <button>Rename</button>
      </form>
      <form onSubmit={create}>
        <label>
          New board
          <input name="title" defaultValue={preset} required maxLength={60} />
        </label>
        <label>
          Start with
          <select value={template} onChange={(e) => choose(e.target.value)}>
            {["Blank", "Scoreboard", "Attendance", "Fitness", "Copy"].map(
              (t) => (
                <option key={t}>{t}</option>
              ),
            )}
          </select>
        </label>
        <button className="primary">Create board</button>
      </form>
    </>
  );
}
export function Settings({ data, edit }) {
  return (
    <div className="options">
      <label>
        Appearance
        <select
          value={data.theme}
          onChange={(e) =>
            edit(
              (_, d) => {
                d.theme = e.target.value;
              },
              "",
              false,
            )
          }
        >
          {["System", "Light", "Dark"].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={data.vibrate}
          onChange={() =>
            edit(
              (_, d) => {
                d.vibrate = !d.vibrate;
              },
              "",
              false,
            )
          }
        />{" "}
        Vibration on supported devices
      </label>
      <h3>Keyboard shortcuts</h3>
      <p>
        N creates a counter. Select a card, then use + or − to count, F for
        focus, Enter to edit and Ctrl/⌘ Z to undo. Space counts up when no
        control has focus.
      </p>
      <p>Drag a card icon to reorder. Hold a counting button to repeat.</p>
      <p>
        Data stays in this browser. Download a JSON backup before clearing site
        data or switching devices.
      </p>
    </div>
  );
}
function localDay(time) {
  const d = new Date(time);
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
export function History({ data, b }) {
  const [from, start] = useState(""),
    [until, end] = useState("");
  const rows = data.history.filter(
    (h) =>
      h.board === b.id &&
      localDay(h.time) >= from &&
      (!until || localDay(h.time) <= until),
  );
  const days = {};
  for (const h of rows)
    if (h.action === "Added") {
      const day = localDay(h.time);
      days[day] = (days[day] || 0) + h.after - h.before;
    }
  const values = Object.values(days);
  const dates = Object.keys(days).sort();
  let best = 0,
    streak = 0;
  dates.forEach((date, i) => {
    streak =
      i && Date.parse(date) - Date.parse(dates[i - 1]) === 86400000
        ? streak + 1
        : 1;
    best = Math.max(best, streak);
  });
  return (
    <>
      <p>{b.name} · Last 1,000 changes across all boards</p>
      <div className="fields">
        <label>
          From
          <input type="date" onChange={(e) => start(e.target.value)} />
        </label>
        <label>
          Through
          <input type="date" onChange={(e) => end(e.target.value)} />
        </label>
      </div>
      {!rows.length ? (
        <p>No activity in this period.</p>
      ) : (
        <>
          <h3>Units added · {values.reduce((a, n) => a + n, 0)}</h3>
          {values.length > 0 && (
            <small>
              Best day: {Math.max(...values)} · Average per active day:{" "}
              {(values.reduce((a, n) => a + n, 0) / values.length).toFixed(1)} ·
              Longest streak: {best} days
            </small>
          )}
          {Object.entries(days)
            .slice(0, 7)
            .map(([day, n]) => (
              <div key={day} className="row">
                <small>{day}</small>
                <meter value={n} max={Math.max(...values)} />
                {n}
              </div>
            ))}
          <button
            onClick={() =>
              download(
                "history.csv",
                csv([
                  ["Time", "Counter", "Action", "Before", "After"],
                  ...rows.map((h) => [
                    new Date(h.time).toISOString(),
                    h.name,
                    h.action,
                    h.before,
                    h.after,
                  ]),
                ]),
                "text/csv",
              )
            }
          >
            Export history CSV
          </button>
          {rows.map((h, i) => (
            <p key={i}>
              <b>{h.name}</b> · {h.before} → {h.after}
              <br />
              <small>
                {h.action} · {new Date(h.time).toLocaleString()}
              </small>
            </p>
          ))}
        </>
      )}
    </>
  );
}
function image(b) {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 150 + b.items.length * 96;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#faf9f5";
  ctx.fillRect(0, 0, 1080, canvas.height);
  ctx.fillStyle = "#191919";
  ctx.font = "bold 40px sans-serif";
  ctx.fillText("Klikeraj / " + b.name, 40, 78, 990);
  b.items.forEach((c, i) => {
    const y = 120 + i * 96;
    ctx.fillStyle = colors[c.color];
    ctx.fillRect(40, y, 1000, 86);
    ctx.fillStyle = "#191919";
    ctx.font = "32px sans-serif";
    ctx.fillText(c.name, 64, y + 54, 600);
    ctx.textAlign = "right";
    ctx.fillText(c.value + (c.goal ? " / " + c.goal : ""), 1016, y + 54, 340);
    ctx.textAlign = "left";
  });
  canvas.toBlob((blob) =>
    blob
      ? download("board.png", blob, "image/png")
      : window.alert("Board too large. Try CSV."),
  );
}
export function Files({ data, b, edit, close, search }) {
  const [link, share] = useState(""),
    [copied, mark] = useState(false);
  const [preview, set] = useState(null),
    [error, fail] = useState("");
  async function read(e) {
    const file = e.target.files[0];
    set(null);
    fail("");
    if (!file) return;
    try {
      if (file.size > 5000000) throw Error();
      set(validate(JSON.parse(await file.text())));
    } catch {
      fail("Choose a valid Klikeraj JSON backup under 5 MB.");
    }
  }
  function restore(replace) {
    if (replace) {
      if (
        !window.confirm(
          "Replace all boards? A backup of your current data will download first.",
        )
      )
        return;
      download("before-import.json", JSON.stringify(data));
    }
    edit((_, d) => {
      if (replace) {
        for (const k of Object.keys(d)) d[k] = preview[k];
        return;
      }
      const map = new Map();
      for (const a of preview.boards) {
        const id = uid();
        map.set(a.id, id);
        d.boards.push({
          ...a,
          id,
          items: a.items.map((c) => ({ ...c, id: uid() })),
        });
      }
      d.history = [
        ...d.history,
        ...preview.history.map((h) => ({ ...h, board: map.get(h.board) })),
      ]
        .sort((a, b) => b.time - a.time)
        .slice(0, 1000);
    }, "Backup imported");
    search("");
    close();
  }
  return (
    <div className="options">
      <h3>{b.name}</h3>
      <button
        onClick={() =>
          download(
            "board.csv",
            csv([
              ["Counter", "Value", "Goal", "Step", "Updated"],
              ...b.items.map((c) => [
                c.name,
                c.value,
                c.goal,
                c.step,
                new Date(c.updated).toISOString(),
              ]),
            ]),
            "text/csv",
          )
        }
      >
        Download CSV
      </button>
      <button onClick={() => image(b)}>Save image (PNG)</button>
      <button
        onClick={() => {
          search("");
          close();
          setTimeout(() => window.print(), 100);
        }}
      >
        Print / Save PDF
      </button>
      <button onClick={() => share(shareLink(b))}>
        Share read-only snapshot
      </button>
      {link &&
        (link.length > 8000 ? (
          <p>Board too large for a link. Use PNG or CSV instead.</p>
        ) : (
          <>
            <p>
              Anyone with this link can see the board title, names, values and
              goals. It won’t update or expire.
            </p>
            <input
              aria-label="Snapshot link"
              value={link}
              readOnly
              onFocus={(e) => e.target.select()}
            />
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  mark(true);
                } catch {
                  fail("Select the link and copy it manually.");
                }
              }}
            >
              {copied ? "Copied" : "Copy link"}
            </button>
          </>
        ))}
      <h3>All boards</h3>
      <button
        className="primary"
        onClick={() => download("backup.json", JSON.stringify(data, null, 2))}
      >
        Download JSON backup
      </button>
      <label>
        Import JSON backup
        <input type="file" accept=".json" onChange={read} />
      </label>
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <p>
            {preview.boards
              .map((a) => a.name + " (" + a.items.length + ")")
              .join(", ")}
          </p>
          <button onClick={() => restore(false)}>Add as separate boards</button>
          <button className="danger" onClick={() => restore(true)}>
            Replace all boards
          </button>
        </>
      )}
    </div>
  );
}
