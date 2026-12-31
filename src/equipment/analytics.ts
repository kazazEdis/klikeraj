import {localDay} from '../model';
import {openLoans, type State, type Tool} from './register';
import {project} from './history';
import {modelKey} from './models';

const day = 86400000;
export function snapshot(data: State, date: string): State {
  if (!date) return data;
  const end = new Date(date + 'T23:59:59.999').getTime();
  if (!Number.isFinite(end)) return data;
  const rows = (data.rows ?? [])
    .filter((v) => Date.parse(v.from) <= end)
    .map((v) => ({
      ...v,
      until: v.until && Date.parse(v.until) <= end ? v.until : '',
    }));
  return {...data, ...project(rows)};
}
export function valuation(item: Tool, asOf: string) {
  const a = item.asset;
  if (!a?.price) return null;
  const value = Number(a.price);
  if (!a.purchased || !a.life) return null;
  const age = Math.max(0, Date.parse(asOf) - Date.parse(a.purchased));
  return (
    Math.round(
      value * Math.max(0, 1 - age / (365.2425 * day * Number(a.life))) * 100,
    ) / 100
  );
}
export function low(item: Tool) {
  const a = item.asset;
  return (
    !!a?.quantity && !!a.minimum && Number(a.quantity) <= Number(a.minimum)
  );
}
export function metrics(data: State, asOf = localDay(), now = Date.now()) {
  const active = data.tools.filter((x) => x.reason !== 'Retired');
  const loans = openLoans(data);
  const completed = data.loans.filter((x) => x.back);
  const overdue = Array.from(loans.values()).filter(
    (l) => l.out.expected && l.out.expected < asOf,
  );
  const serials = new Map<string, number>();
  const groups = new Map<
    string,
    {name: string; items: number; out: number; cost: number; repairs: number}
  >();
  let purchase = 0,
    net = 0,
    priced = 0,
    valued = 0,
    repair = 0,
    used = 0,
    possible = 0;
  const first = new Map<string, number>();
  for (const v of data.rows ?? [])
    if (!first.has(v.tag)) first.set(v.tag, Date.parse(v.from));
  const byTag = new Map<string, number>();
  for (const l of data.loans) {
    const from = Math.max(now - 30 * day, Date.parse(l.out.time));
    const to = Math.min(now, l.back ? Date.parse(l.back.time) : now);
    byTag.set(l.tag, (byTag.get(l.tag) ?? 0) + Math.max(0, to - from));
  }
  for (const x of active) {
    const serial = x.serial.toUpperCase();
    if (serial) serials.set(serial, (serials.get(serial) ?? 0) + 1);
    if (!x.asset?.quantity) {
      possible += Math.max(
        0,
        now - Math.max(now - 30 * day, first.get(x.tag) ?? now - 30 * day),
      );
      used += byTag.get(x.tag) ?? 0;
    }
    const count = Number(x.asset?.quantity ?? 1);
    const cost = Number(x.asset?.price || 0) * count;
    if (x.asset?.price) {
      priced++;
      purchase += cost;
    }
    const book = valuation(x, asOf);
    if (book !== null) {
      valued++;
      net += book * count;
    }
    repair += Number(x.cost || 0);
    const key = modelKey(x.model);
    const g = groups.get(key) ?? {
      name: x.model,
      items: 0,
      out: 0,
      cost: 0,
      repairs: 0,
    };
    g.items++;
    g.out += Number(loans.has(x.tag));
    g.cost += cost;
    g.repairs += Number(x.cost || 0);
    groups.set(key, g);
  }
  return {
    purchase,
    net,
    priced,
    valued,
    repair,
    active,
    overdue,
    out: loans.size,
    overdueRate: loans.size
      ? Math.round((100 * overdue.length) / loans.size)
      : null,
    avgDays: completed.length
      ? Math.round(
          (10 *
            completed.reduce(
              (sum, l) =>
                sum + (Date.parse(l.back!.time) - Date.parse(l.out.time)) / day,
              0,
            )) /
            completed.length,
        ) / 10
      : null,
    damaged: completed.filter((l) => l.back?.condition === 'Damaged').length,
    returns: completed.length,
    utilization: possible ? Math.round((100 * used) / possible) : null,
    duplicates: [...serials].filter(([, n]) => n > 1).map(([s]) => s),
    models: [
      [
        'Model key',
        'Model',
        'Tags',
        'On loan',
        'Purchase EUR',
        'Last repairs EUR',
      ],
      ...Array.from(groups, ([key, g]) => [
        key,
        g.name,
        g.items,
        g.out,
        g.cost.toFixed(2),
        g.repairs.toFixed(2),
      ]),
    ],
  };
}

export function countRows(data: State, site: string, seen: Set<string>) {
  const open = openLoans(data);
  const tags = new Set<string>();
  const result: string[][] = [];
  for (const x of data.tools) {
    const key = x.tag.toUpperCase();
    tags.add(key);
    const found = seen.has(key);
    const elsewhere = site && site !== x.site;
    if ((elsewhere || x.reason === 'Retired') && !found) continue;
    const loan = open.get(x.tag);
    const status =
      elsewhere || x.reason === 'Retired'
        ? 'Unexpected'
        : loan
          ? found
            ? 'Check return'
            : 'Checked out'
          : found
            ? 'Counted'
            : 'Not found';
    result.push([
      x.tag,
      x.model,
      x.site ?? '',
      status,
      loan?.worker ?? '',
      x.asset?.quantity ?? '',
    ]);
  }
  for (const key of seen)
    if (!tags.has(key)) result.push([key, '', '', 'Unknown tag', '', '']);
  return result;
}
export function reminders(data: State) {
  const open = openLoans(data);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Klikeraj//Inventory//EN',
  ];
  for (const x of data.tools.filter((x) => x.reason !== 'Retired')) {
    for (const [kind, date] of [
      ['Return', open.get(x.tag)?.out.expected],
      ['Inspection', x.due],
      ['Warranty', x.asset?.warranty],
      ['Reservation', x.asset?.start],
    ]) {
      if (!date) continue;
      const title = (kind + ' #' + x.tag + ' ' + x.model)
        .replace(/[\r\n]/g, ' ')
        .replace(/[\\,;]/g, '\\$&');
      lines.push(
        'BEGIN:VEVENT',
        'UID:' +
          encodeURIComponent(x.tag) +
          '-' +
          kind +
          '-' +
          date +
          '@klikeraj.com',
        'DTSTAMP:' +
          new Date().toISOString().replace(/[-:]/g, '').split('.')[0] +
          'Z',
        'DTSTART;VALUE=DATE:' + date.replaceAll('-', ''),
        'SUMMARY:' + title,
        'BEGIN:VALARM',
        'TRIGGER:-P1D',
        'ACTION:DISPLAY',
        'DESCRIPTION:' + title,
        'END:VALARM',
        'END:VEVENT',
      );
    }
  }
  return [...lines, 'END:VCALENDAR', ''].join('\r\n');
}
