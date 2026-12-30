import { useState } from "react";
import { board } from "./model";

// Only the board title, labels, values, colors and targets leave the browser.
export function shareLink(b) {
  const payload = [
    b.name,
    b.items.map(({ name, value, color, goal }) => [name, value, color, goal]),
  ];
  return (
    window.location.origin +
    "/#view=" +
    encodeURIComponent(JSON.stringify(payload))
  );
}
export default function Share() {
  const [snapshot] = useState(() => {
    try {
      const [name, rows] = JSON.parse(
        decodeURIComponent(window.location.hash.slice(6)),
      );
      const b = board(
        name,
        rows.map(([name, value, color, goal]) => ({
          name,
          value,
          color,
          goal,
        })),
      );
      if (
        [name, ...b.items.map((c) => c.name)].some(
          (x) => typeof x !== "string" || x.length > 60,
        ) ||
        b.items.some(
          (c) =>
            !Number.isSafeInteger(c.value) ||
            !(c.goal === null || Number.isSafeInteger(c.goal)),
        )
      )
        return null;
      return b;
    } catch {
      return null;
    }
  });
  return (
    <main className="wrap">
      <div className="heading">
        <a className="logo" href="/">
          <img src="/favicon.svg" width="36" alt="" />
          Klikeraj
        </a>
        <p>Read-only snapshot</p>
        <h1>{snapshot ? snapshot.name : "Invalid snapshot link"}</h1>
      </div>
      {snapshot?.items.map((c, i) => (
        <p className="row" key={i}>
          <span>{c.name}</span>
          <strong>
            {c.value}
            {c.goal ? " / " + c.goal : ""}
          </strong>
        </p>
      ))}
      <a href="/">Open my counters</a>
    </main>
  );
}
