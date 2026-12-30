import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import {
  active,
  initial,
  key,
  validate,
  due,
  zero,
  record,
  colors,
  uid,
} from "./model";
import { Editor, Boards, History, Files, Settings } from "./Panels";
import "./App.css";

function load() {
  try {
    const raw = localStorage.getItem(key);
    return { raw, data: raw === null ? initial() : validate(JSON.parse(raw)) };
  } catch {
    return { data: initial(), blocked: true };
  }
}
function Modal({ title, close, children, large }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={large ? "large" : ""}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <div className="row">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
function Card({ c, change, open, focus, select, move }) {
  const percent = c.goal
    ? Math.min(100, Math.max(0, (100 * c.value) / c.goal))
    : 0;
  const timer = useRef(),
    repeated = useRef(false);
  function stop() {
    clearTimeout(timer.current);
  }
  useEffect(() => stop, []);
  function count(sign) {
    const label = sign > 0 ? "Increase" : "Decrease";
    return (
      <button
        className={sign > 0 ? "plus" : "minus"}
        disabled={sign > 0 ? c.value >= c.max : c.value <= c.min}
        title={label + " by " + c.step}
        aria-label={label + " " + c.name}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          stop();
          repeated.current = false;
          function repeat() {
            repeated.current = true;
            change(c, sign);
            timer.current = setTimeout(repeat, 125);
          }
          timer.current = setTimeout(repeat, 500);
        }}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => {
          if (!e.detail || !repeated.current) change(c, sign);
        }}
      >
        <Icon name={sign > 0 ? "plus" : "minus"} size={26} />
        {c.step !== 1 && c.step < 100 && c.step}
      </button>
    );
  }
  return (
    <article
      style={{ "--tone": colors[c.color] }}
      onPointerDown={() => select(c)}
      onFocus={() => select(c)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => move(e.dataTransfer.getData("text/plain"), c.id)}
    >
      <div className="row top">
        <span
          className="badge"
          draggable={!focus}
          title="Drag to reorder"
          onDragStart={(e) => e.dataTransfer.setData("text/plain", c.id)}
        >
          <Icon name={c.icon} size={22} />
        </span>
        <button className="name" onClick={() => open("Edit counter", c)}>
          {c.name}
        </button>
        {!focus && (
          <button
            aria-label={"Options for " + c.name}
            onClick={() => open("Counter options", c)}
          >
            <Icon name="more" />
          </button>
        )}
      </div>
      <div className="controls">
        {count(-1)}
        <button
          className="value"
          aria-label={"Set value for " + c.name}
          onClick={() => open("Set value", c)}
          style={{ "--digits": String(c.value).length }}
        >
          <span aria-live="polite">{c.value}</span>
        </button>
        {count(1)}
      </div>
      <div className="goal">
        {c.goal ? (
          <>
            <div className="row">
              <span>
                {percent === 100 ? "✓ Goal reached" : "Goal · " + c.goal}
              </span>
              <b>{Math.floor(percent)}%</b>
            </div>
            <div className="track">
              <div style={{ width: percent + "%" }} />
            </div>
          </>
        ) : (
          <button onClick={() => open("Edit counter", c)}>+ Set a goal</button>
        )}
      </div>
      <div className="row foot">
        <button onClick={() => change(c, 0)}>
          <Icon name="reset" size={16} />
          Reset
        </button>
        {!focus && (
          <button onClick={() => open("Focus", c)}>
            <Icon name="focus" size={16} />
            Focus
          </button>
        )}
      </div>
    </article>
  );
}
export default function App() {
  const [start] = useState(load);
  const [data, set] = useState(start.data),
    current = useRef(data),
    raw = useRef(start.raw);
  const [warning, warn] = useState(
    start.blocked
      ? "Storage unavailable or unreadable. Changes are temporary. Export a backup."
      : "",
  );
  const [panel, show] = useState(
      window.location.hash.startsWith("#template-") ? "Boards" : "",
    ),
    [id, pick] = useState(""),
    [query, search] = useState(""),
    [toast, say] = useState("");
  const stack = useRef([]),
    timeout = useRef(),
    selected = useRef("");
  const b = active(data),
    item = b.items.find((x) => x.id === id);
  const open = (name, c) => {
    pick(c?.id);
    show(name);
  };
  const close = () => {
    show("");
    if (window.location.hash.startsWith("#template-"))
      window.history.replaceState(null, "", "/");
  };
  function notify(text) {
    say(text);
    clearTimeout(timeout.current);
    timeout.current = setTimeout(() => say(""), 5200);
  }
  function save(next) {
    current.current = next;
    set(next);
    if (start.blocked) return;
    try {
      if (localStorage.getItem(key) !== raw.current) {
        warn(
          "Another tab changed these counters. Export your work and reload to continue saving.",
        );
        return;
      }
      const json = JSON.stringify(next);
      localStorage.setItem(key, json);
      raw.current = json;
      warn("");
    } catch {
      warn("Unable to save on this device. Export a backup before leaving.");
    }
  }
  function edit(fn, message = "", remember = true) {
    const old = current.current,
      next = JSON.parse(JSON.stringify(old));
    if (fn(active(next), next) === false) return;
    if (remember) stack.current = [old, ...stack.current.slice(0, 29)];
    save(next);
    if (message) notify(message);
  }
  function undo() {
    if (stack.current.length) {
      const prior = stack.current.shift();
      save(prior);
      search("");
      close();
      say("");
    }
  }
  function change(c, sign) {
    edit(
      (board, d) => {
        const x = board.items.find((i) => i.id === c.id);
        if (!x) return false;
        const value = sign
          ? Math.min(x.max, Math.max(x.min, x.value + x.step * sign))
          : zero(x);
        if (x.value === value) return false;
        if (d.vibrate) navigator.vibrate?.(12);
        if (sign) say("");
        if (x.goal && value >= x.goal && x.value < x.goal)
          notify(x.name + " goal reached!");
        record(
          d,
          x,
          value,
          sign === 0 ? "Reset" : sign > 0 ? "Added" : "Subtracted",
        );
      },
      sign ? "" : c.name + " reset",
    );
  }
  function move(from, to) {
    edit((board) => {
      const a = board.items.findIndex((x) => x.id === from),
        i = board.items.findIndex((x) => x.id === to);
      if (a < 0 || i < 0 || a === i) return false;
      board.items.splice(i, 0, ...board.items.splice(a, 1));
    });
  }
  useEffect(() => {
    const tick = () => edit((_, d) => due(d), "Scheduled reset");
    tick();
    const interval = setInterval(tick, 30000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
    // Uses refs so timers always operate on the latest board.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = data.theme;
    function shortcut(e) {
      if (e.target.matches("input,textarea,select") || e.altKey || e.repeat)
        return;
      if (e.metaKey || e.ctrlKey) {
        if (e.key === "z" && !panel) {
          e.preventDefault();
          undo();
        }
        return;
      }
      if (panel && panel !== "Focus") return;
      const c = panel
        ? item
        : visible.find((x) => x.id === selected.current) || visible[0];
      if (e.key === "n" && !panel) open("New counter");
      if (!c) return;
      if (e.key === "f") panel ? close() : open("Focus", c);
      if (e.key === "Enter" && !e.target.closest("button,a,summary"))
        open("Edit counter", c);
      if (
        ["+", "=", "-"].includes(e.key) ||
        (e.key === " " && !e.target.closest("button,a,summary"))
      ) {
        e.preventDefault();
        change(c, e.key === "-" ? -1 : 1);
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  const props = { b, data, item, panel, edit, open, close, search };
  const card = (c, focus = false) => (
    <Card
      key={c.id}
      {...{ c, focus, move, change, open }}
      select={(x) => (selected.current = x.id)}
    />
  );
  const visible = b.items.filter((c) =>
    c.name.toLowerCase().includes(query.toLowerCase()),
  );
  const index = b.items.indexOf(item);
  return (
    <>
      <header>
        <div className="wrap row">
          <a className="logo" href="/">
            <img src="/favicon.svg" width="36" height="36" alt="" />
            Klikeraj
          </a>
          <nav>
            <button aria-label="History" onClick={() => open("History")}>
              <Icon name="history" />
              <span>History</span>
            </button>
            <button
              aria-label="Export and import"
              onClick={() => open("Export & import")}
            >
              <Icon name="export" />
              <span>Export</span>
            </button>
            <button aria-label="Settings" onClick={() => open("Settings")}>
              <Icon name="settings" />
            </button>
          </nav>
        </div>
      </header>
      <main className="wrap">
        {warning && <p role="alert">{warning}</p>}
        <div className="heading row">
          <div>
            <h1>
              <button title="Manage boards" onClick={() => open("Boards")}>
                {b.name}
                <Icon name="down" size={25} />
              </button>
            </h1>
            <small>
              {b.items.length} counter{b.items.length !== 1 ? "s" : ""}　·　
              {warning ? "Unsaved" : "✓ Saved on this device"}
            </small>
          </div>
          <button
            className="primary"
            aria-label="New counter"
            onClick={() => open("New counter")}
          >
            <Icon name="plus" />
            <span>New counter</span>
          </button>
        </div>
        <div className="row tools">
          <div className="seg">
            {["Grid", "List"].map((name, i) => (
              <button
                key={name}
                aria-label={name + " view"}
                aria-pressed={!!i === data.compact}
                onClick={() =>
                  edit(
                    (_, d) => {
                      d.compact = !!i;
                    },
                    "",
                    false,
                  )
                }
              >
                <Icon name={name.toLowerCase()} size={17} />
              </button>
            ))}
          </div>
          {(b.items.length > 3 || query) && (
            <input
              type="search"
              aria-label="Filter counters"
              placeholder="Find a counter"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          )}
          <button disabled={!stack.current.length} onClick={undo}>
            <Icon name="undo" size={17} /> Undo
          </button>
        </div>
        <div className={data.compact ? "cards compact" : "cards"}>
          {visible.map((c) => card(c))}
        </div>
        {!visible.length && (
          <p>
            {query
              ? "No matching counters."
              : "Create a counter to get started."}
          </p>
        )}
      </main>
      {panel && (
        <Modal
          key={panel}
          title={panel}
          close={close}
          large={panel === "Focus"}
        >
          {panel === "Focus" && item && card(item, true)}
          {["New counter", "Edit counter", "Set value"].includes(panel) && (
            <Editor {...props} />
          )}
          {panel === "Boards" && <Boards {...props} />}
          {panel === "History" && <History {...props} />}
          {panel === "Settings" && <Settings {...props} />}
          {panel === "Export & import" && <Files {...props} />}
          {panel === "Counter options" && item && (
            <div className="options">
              <button onClick={() => open("Edit counter", item)}>
                Edit counter
              </button>
              <button
                onClick={() => {
                  edit(
                    (a) => a.items.splice(index + 1, 0, { ...item, id: uid() }),
                    "Counter duplicated",
                  );
                  close();
                }}
              >
                Duplicate
              </button>
              {[-1, 1].map((n) => (
                <button
                  key={n}
                  disabled={!b.items[index + n]}
                  onClick={() => {
                    move(id, b.items[index + n].id);
                    close();
                  }}
                >
                  Move {n < 0 ? "earlier" : "later"}
                </button>
              ))}
              <button
                className="danger"
                onClick={() => {
                  edit((a) => a.items.splice(index, 1), item.name + " deleted");
                  close();
                }}
              >
                Delete counter
              </button>
            </div>
          )}
          {toast && <button onClick={undo}>{toast} · Undo</button>}
        </Modal>
      )}
      {toast && !panel && (
        <div role="status" className="toast">
          {toast}
          <button onClick={undo}>Undo</button>
        </div>
      )}
    </>
  );
}
