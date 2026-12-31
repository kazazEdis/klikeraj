import {modelKey} from './models';
import {uid, isObject} from '../model';
import {
  assetText,
  validateRegister,
  validDetails,
  validMedia,
  openLoans,
  conditions,
  type Tool,
  type State,
  type Register,
  type Inspection,
  type Loan,
} from './register';

export interface Version extends Tool {
  expected?: string;
  actor?: string;
  id: string;
  from: string;
  until: string;
  person: string;
  event: 'Register' | 'Edit' | 'Issue' | 'Return';
  condition: Inspection['condition'] | '';
  note: string;
  photo: string;
  extra?: string[];
  signature?: string;
}
export const columns = [
  'Version ID',
  'Tag',
  'Model',
  'Serial',
  'Event',
  'Status',
  'Person',
  'Condition',
  'Notes',
  'Photo URL',
  'Valid from UTC',
  'Valid to UTC',
  'Current',
  'Photo folder',
  'Site',
  'Last service',
  'Next inspection',
  'Cost EUR',
  'Additional photos',
  'Signature URL',
  'Expected return',
  'Recorded by',
  'Hold reason',
  'Category',
  'Registration photo URL',
  'Asset details JSON',
];
export function tableRows(
  rows: Version[],
  folder: string,
  files: Record<string, string>,
) {
  return [
    columns,
    ...rows.map((v) => [
      v.id,
      v.tag,
      v.model,
      v.serial,
      v.event,
      v.person ? 'Out' : v.hold ? 'Hold' : 'Available',
      v.person,
      v.condition,
      v.note,
      v.photo
        ? 'https://drive.google.com/file/d/' + files[v.photo] + '/view'
        : '',
      v.from,
      v.until,
      v.until ? 'FALSE' : 'TRUE',
      folder,
      v.site ?? '',
      v.serviced ?? '',
      v.due ?? '',
      v.cost ?? '',
      (v.extra ?? [])
        .map((k) => 'https://drive.google.com/file/d/' + files[k] + '/view')
        .join(' '),
      v.signature
        ? 'https://drive.google.com/file/d/' + files[v.signature] + '/view'
        : '',
      v.expected ?? '',
      v.actor ?? '',
      v.reason ?? '',
      v.category ?? '',
      v.cover
        ? 'https://drive.google.com/file/d/' + files[v.cover] + '/view'
        : '',
      assetText(v.asset),
    ]),
  ];
}
function append(
  rows: Version[],
  tool: Tool,
  event: Version['event'],
  person = '',
  check?: Inspection,
  time = new Date().toISOString(),
) {
  const last = rows.find((v) => v.tag === tool.tag && !v.until);
  const from = check?.time ?? time;
  if (last) last.until = from;
  const asset = {...tool.asset};
  for (const [field, key] of [
    ['model', 'modelId'],
    ['category', 'categoryId'],
    ['site', 'locationId'],
  ] as const) {
    const value = tool[field];
    if (!value) continue;
    const known = rows.find(
      (row) => modelKey(row[field] ?? '') === modelKey(value),
    );
    asset[key] = known?.asset?.[key] ?? known?.id ?? asset[key] ?? uid();
  }
  if (person) {
    const known = rows.find((row) => modelKey(row.person) === modelKey(person));
    asset.personId = known?.asset?.personId ?? known?.id ?? uid();
  } else delete asset.personId;
  rows.push({
    ...tool,
    asset,
    id: uid(),
    event,
    person,
    from,
    until: '',
    condition: check?.condition ?? last?.condition ?? '',
    note: check?.note ?? '',
    photo: check?.photo ?? '',
    extra: check?.extra,
    signature: check?.signature,
    expected: check?.expected ?? (person ? last?.expected : undefined),
    actor: check?.actor,
  });
}
// Legacy registers have no acquisition date. Begin with the first known event.
export function upgrade(data: Register) {
  const rows: Version[] = [];
  for (const tool of data.tools) {
    const loans = data.loans.filter((x) => x.tag === tool.tag);
    const available = {...tool, hold: false, reason: undefined};
    if (!loans.length) append(rows, tool, 'Register');
    for (const loan of loans) {
      append(rows, available, 'Issue', loan.worker, loan.out);
      if (loan.back) append(rows, available, 'Return', '', loan.back);
    }
    if (loans.length && tool.hold)
      append(rows, tool, 'Edit', loans.find((l) => !l.back)?.worker);
  }
  return rows;
}
export function evolve(prev: State, next: State) {
  if (next.rows !== prev.rows) return next.rows ?? upgrade(next);
  const rows = (prev.rows ?? upgrade(prev)).map((v) => ({...v}));
  const old = openLoans(prev),
    active = openLoans(next);
  for (const tool of next.tools) {
    const prior = prev.tools.find((x) => x.tag === tool.tag);
    const loan = active.get(tool.tag);
    if (!prior) append(rows, tool, 'Register');
    else if (!old.has(tool.tag) && loan)
      append(rows, tool, 'Issue', loan.worker, loan.out);
    else if (old.has(tool.tag) && !loan) {
      const returned = next.loans.find(
        (l) => l.tag === tool.tag && l.out.time === old.get(tool.tag)?.out.time,
      );
      if (!returned?.back) throw Error('Missing return inspection');
      append(rows, tool, 'Return', '', returned.back);
    } else if (
      prior.cover !== tool.cover ||
      prior.category !== tool.category ||
      assetText(prior.asset) !== assetText(tool.asset) ||
      prior.reason !== tool.reason ||
      prior.site !== tool.site ||
      prior.serviced !== tool.serviced ||
      prior.due !== tool.due ||
      prior.cost !== tool.cost ||
      prior.model !== tool.model ||
      prior.serial !== tool.serial ||
      prior.hold !== tool.hold
    )
      append(rows, tool, 'Edit', loan?.worker);
  }
  return rows;
}
function valid(value: unknown): value is Version {
  if (!isObject(value)) return false;
  const {
    id,
    from,
    until,
    tag,
    model,
    serial,
    hold,
    person,
    condition,
    event,
    note,
    photo,
  } = value;
  return (
    validDetails(value) &&
    (!value.reason || hold === true) &&
    validMedia(value) &&
    typeof id === 'string' &&
    !!id &&
    typeof from === 'string' &&
    new Date(from).toISOString() === from &&
    typeof until === 'string' &&
    (!until || until >= from) &&
    typeof person === 'string' &&
    typeof note === 'string' &&
    typeof photo === 'string' &&
    (condition === '' || conditions.some((x) => x === condition)) &&
    ['Issue', 'Return', 'Register', 'Edit'].some((x) => x === event) &&
    validateRegister({tools: [{tag, model, serial, hold}], loans: []}).tools
      .length === 1
  );
}
// Rebuild the UI views from the single version chain for each physical tag.
export function project(input: unknown) {
  if (!Array.isArray(input) || !input.every(valid)) throw Error();
  const rows: Version[] = input;
  const last = new Map<string, Version>(),
    active = new Map<string, Loan>();
  const loans: Loan[] = [];
  if (new Set(rows.map((v) => v.id)).size !== rows.length) throw Error();
  for (const v of rows) {
    const prev = last.get(v.tag);
    if (prev && prev.until !== v.from) throw Error();
    const loan = active.get(v.tag);
    if (v.event === 'Issue' || v.event === 'Return') {
      if (!v.condition) throw Error();
      const check = {
        time: v.from,
        expected: v.expected,
        actor: v.actor,
        condition: v.condition,
        note: v.note,
        photo: v.photo,
        extra: v.extra,
        signature: v.signature,
      };
      if (v.event === 'Issue') {
        if (
          loan ||
          !v.person ||
          v.hold ||
          prev?.hold ||
          v.condition === 'Damaged'
        )
          throw Error();
        const entry = {tag: v.tag, worker: v.person, out: check};
        active.set(v.tag, entry);
        loans.push(entry);
      } else {
        if (!loan || v.person) throw Error();
        loan.back = check;
        active.delete(v.tag);
      }
    } else if (
      v.person !== (loan?.worker ?? '') ||
      v.photo ||
      v.extra ||
      v.signature ||
      !!prev !== (v.event === 'Edit')
    )
      throw Error();
    last.set(v.tag, v);
  }
  const tools = Array.from(
    last.values(),
    ({
      tag,
      model,
      serial,
      hold,
      reason,
      until,
      site,
      serviced,
      due,
      cost,
      category,
      cover,
      asset,
    }) => {
      if (until) throw Error();
      return {
        tag,
        model,
        serial,
        hold,
        reason,
        site,
        serviced,
        due,
        cost,
        category,
        cover,
        asset,
      };
    },
  );
  return {...validateRegister({tools, loans}), rows};
}
