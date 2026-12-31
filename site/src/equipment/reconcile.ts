import {checkHistory, type pull} from './google';
import {project} from './history';
import type {State} from './register';

// Only combine independent changes. A shared tag needs an explicit choice.
export function reconcile(
  local: State,
  remote: Awaited<ReturnType<typeof pull>>,
) {
  const base = local.link?.count;
  if (base === undefined || !local.rows || base > local.rows.length)
    throw Error('Conflict');
  const edits = local.rows.slice(base);
  const baseline = local.rows.slice(0, base).map((v) => ({...v}));
  const closures = new Set(edits.map((v) => v.tag));
  for (const tag of closures) {
    const current = baseline.filter((v) => v.tag === tag).at(-1);
    if (current) current.until = '';
  }
  checkHistory(
    {...local, rows: baseline},
    {data: remote.data, folder: remote.link.folder, legacy: false},
  );
  const changed = new Set(
    remote.data.rows.slice(base).map((v) => v.tag.toUpperCase()),
  );
  const conflicts = [...closures].filter((tag) =>
    changed.has(tag.toUpperCase()),
  );
  if (conflicts.length) return {conflicts};
  const combined = remote.data.rows.map((v) => ({...v}));
  for (const row of edits) {
    const last = combined.find((v) => v.tag === row.tag && !v.until);
    if (last) last.until = row.from;
    combined.push({...row});
  }
  return {
    merged: {...local, ...project(combined), link: remote.link, dirty: true},
  };
}
