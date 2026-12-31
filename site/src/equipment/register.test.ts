import {reconcile} from './reconcile';
import {rotateHead, sheetUpdates} from './google';
import {photoKeys} from './register';
import {evolve, project, upgrade, tableRows} from './history';
import {expect, test} from 'vitest';
import {
  empty,
  handoff,
  openLoans,
  parseTools,
  validateRegister,
  type Inspection,
} from './register';
import {checkHistory, parseSheet, sheetId} from './google';
import {unpack} from './storage';

const tools = parseTools(
  'Tag,Model,Serial\r\n01,"Drill, 18V",00123\r\n02,"Drill, 18V",00456',
);
const start = {...empty, tools};
const out: Inspection = {
  time: '2026-03-01T07:00:00.000Z',
  condition: 'Worn',
  note: 'Scuff',
  photo: 'out-photo-1',
};
const back: Inspection = {
  time: '2026-03-01T15:00:00.000Z',
  condition: 'Damaged',
  note: 'Split grip',
  photo: 'return-photo-1',
};
const issued = handoff(start, tools[0], 'Crew A', out, false);
const returned = handoff(issued, tools[0], '', back, true);

test('preserves equipment tags and serial numbers as text', () => {
  expect(tools[0]).toMatchObject({
    tag: '01',
    serial: '00123',
    model: 'Drill, 18V',
  });
  expect(() => parseTools('Tag,Model,Serial\na,Drill,1\nA,Drill,2')).toThrow();
  expect(() => parseTools('tag,model\n03,Saw')).toThrow();
});
test('pairs the correct worker, timestamps and photos across handoffs', () => {
  expect(openLoans(issued).get('01')?.worker).toBe('Crew A');
  expect(() => handoff(issued, tools[0], 'Other', out, false)).toThrow();
  expect(() => handoff(issued, tools[1], '', back, true)).toThrow();
  expect(returned.loans[0]).toEqual({worker: 'Crew A', tag: '01', out, back});
  expect(openLoans(returned).size).toBe(0);
  expect(returned.tools[0].hold).toBe(true);
  expect(() =>
    handoff(returned, returned.tools[0], 'Crew B', back, false),
  ).toThrow();
});
test('rejects unknown, overlapping and backwards handoffs', () => {
  expect(() => validateRegister({...issued, tools: []})).toThrow();
  expect(() =>
    validateRegister({...issued, loans: [...issued.loans, ...issued.loans]}),
  ).toThrow();
  expect(() =>
    handoff(
      issued,
      tools[0],
      '',
      {...out, time: '2025-01-01T00:00:00.000Z'},
      true,
    ),
  ).toThrow();
});
test('single SCD2 table preserves current custody and closed intervals', () => {
  const rows = upgrade(returned);
  expect(project(rows).loans).toEqual(returned.loans);
  const versions = rows.filter((v) => v.tag === '01');
  expect(versions.filter((v) => !v.until)).toHaveLength(1);
  expect(versions[0].until).toBe(back.time);
  expect(versions[0].person).toBe('Crew A');
  expect(versions[1].person).toBe('');
  const values = tableRows(rows, 'folder-000001', {
    'out-photo-1': 'photo-000001',
    'return-photo-1': 'photo-000002',
  });
  const sheet = {valueRanges: [{values}]};
  expect(parseSheet(sheet).data.loans[0].back?.photo).toBe('photo-000002');
  values[1][11] = '';
  expect(() => parseSheet(sheet)).toThrow();
  expect(
    sheetId('https://docs.google.com/spreadsheets/d/sheet-000001/edit'),
  ).toBe('sheet-000001');
});
test('refuses partial photo backups', () => {
  expect(() =>
    unpack({...returned, format: 'equipment-v1', photos: {}}),
  ).toThrow();
});

test('edits retain custody until a return closes the current version', () => {
  const rows = upgrade(issued);
  const initial = {...empty, ...project(rows)};
  const edited = {
    ...initial,
    tools: initial.tools.map((tool) => ({...tool, model: 'Corrected'})),
  };
  const history = evolve(initial, edited);
  const view = project(history);
  expect(view.loans[0].worker).toBe('Crew A');
  expect(history.find((v) => v.tag === '01' && !v.until)?.person).toBe(
    'Crew A',
  );
  expect(history[0].model).toBe('Drill, 18V');
  expect(() => project([...history, history[0]])).toThrow();
});

test('auto-sync allows new returns but rejects edits to past custody or photo links', () => {
  const rows = upgrade(issued);
  const folder = 'folder-000001';
  const files = {
    'out-photo-1': 'drive-photo-01',
    'return-photo-1': 'drive-photo-02',
  };
  const previous = {
    ...empty,
    ...project(rows),
    link: {id: 'sheet-0000001', folder, files, synced: '', version: '1'},
  };
  const next = {...previous, ...handoff(previous, tools[0], '', back, true)};
  const values = tableRows(evolve(previous, next), folder, files);
  const incoming = () => parseSheet({valueRanges: [{values}]});
  expect(() => checkHistory(previous, incoming())).not.toThrow();
  values[1][6] = 'Different worker';
  expect(() => checkHistory(previous, incoming())).toThrow('Conflict');
  values[1][6] = 'Crew A';
  values[1][9] = values.at(-1)?.[9] ?? '';
  expect(() => checkHistory(previous, incoming())).toThrow('Conflict');
});
test('returns survive a cloned register without changing previous inspections', () => {
  const initial = {...empty, ...project(upgrade(issued))};
  const next = structuredClone(initial);
  const result = handoff(next, next.tools[0], '', back, true);
  const history = evolve(initial, {...initial, ...result});
  expect(project(history).loans[0]).toEqual(returned.loans[0]);
  expect(initial.loans[0].back).toBeUndefined();
});

test('keeps older 14-column sheets readable', () => {
  const values = tableRows(upgrade(start), 'folder-000001', {}).map((row) =>
    row.slice(0, 14),
  );
  const result = parseSheet({valueRanges: [{values}]});
  expect(result.legacy).toBe(true);
  expect(result.data.tools[0].serial).toBe('00123');
});
test('migration rewrites all media links and retains site and service data', () => {
  const data = handoff(
    start,
    tools[0],
    'Ivan',
    {...out, extra: ['side'], signature: 'signed'},
    false,
  );
  data.tools = [{...data.tools[0]}, ...data.tools.slice(1)];
  Object.assign(data.tools[0], {
    site: 'Zadar',
    cost: '42.50',
    serviced: '2026-03-01',
    due: '2026-05-01',
  });
  const rows = upgrade(data);
  const values = tableRows(rows, 'folder-000001', {
    'out-photo-1': 'drive-main-001',
    side: 'drive-side-001',
    signed: 'drive-sign-001',
  });
  const result = parseSheet({valueRanges: [{values}]}).data;
  expect(result.tools[0]).toMatchObject({
    site: 'Zadar',
    cost: '42.50',
    due: '2026-05-01',
  });
  expect(result.loans[0].out).toMatchObject({
    extra: ['drive-side-001'],
    signature: 'drive-sign-001',
  });
  expect(photoKeys(result)).toHaveLength(3);
  expect(() => unpack({format: 'equipment-v2', rows, photos: {}})).toThrow();
});
test('independent tool edits merge while conflicting custody stays unresolved', () => {
  const link = {
    id: 'sheet-00000001',
    folder: 'folder-0000001',
    files: {},
    version: '1',
    synced: '',
    count: 2,
  };
  const original = {...empty, ...project(upgrade(start)), link};
  function issue(index: number, person: string) {
    const event = {
      ...out,
      time: new Date(Date.now() + 1000).toISOString(),
      photo: '',
    };
    const changed = handoff(
      original,
      original.tools[index],
      person,
      event,
      false,
    );
    const rows = evolve(original, {...original, ...changed});
    return {...original, ...project(rows), dirty: true};
  }
  const local = issue(0, 'Ana');
  const remote = (index: number) => ({
    data: issue(index, 'Ivan'),
    link: {...link, count: 3, version: '2'},
    photos: new Map<string, string>(),
  });
  expect(reconcile(local, remote(0)).conflicts).toEqual(['01']);
  const combined = reconcile(local, remote(1)).merged;
  expect(combined?.loans.map((l) => l.worker)).toEqual(['Ivan', 'Ana']);
  if (!combined) throw Error();
  const updates = sheetUpdates(combined.rows, link.folder, {}, 1000, 3);
  expect(updates).toMatchObject([
    {updateCells: {start: {rowIndex: 1, columnIndex: 11}}},
    {updateCells: {start: {rowIndex: 4, columnIndex: 0}}},
  ]);
  expect(sheetUpdates(combined.rows, link.folder, {}, 1000, 4)).toEqual([]);
});

test('serializes expected dates and Google operators separately from the holder', () => {
  const check = {
    ...out,
    actor: 'admin@example.org',
    expected: '2026-03-05',
    photo: '',
  };
  const current = handoff(start, tools[0], 'Ivan', check, false);
  const values = tableRows(upgrade(current), 'folder-000001', {});
  const restored = parseSheet({valueRanges: [{values}]}).data;
  expect(restored.loans[0]).toMatchObject({worker: 'Ivan', out: check});
  const old = values.map((row) => row.slice(0, 20));
  const legacy = parseSheet({valueRanges: [{values: old}]});
  expect(legacy.legacy).toBe(true);
  expect(legacy.data.loans[0].worker).toBe('Ivan');
  expect(legacy.data.loans[0].out.expected).toBeUndefined();
  expect(() =>
    handoff(current, tools[0], 'Ivan', {...back, photo: ''}, true),
  ).toThrow();
  expect(openLoans(current).size).toBe(1);
});

test('missing tools retain custody until returned and cannot be reissued', () => {
  const held = {
    ...issued,
    tools: [{...tools[0], hold: true, reason: 'Missing' as const}, tools[1]],
  };
  const rows = upgrade(held);
  const values = tableRows(rows, 'folder-000001', {
    'out-photo-1': 'drive-photo-01',
  });
  const current = parseSheet({valueRanges: [{values}]}).data;
  expect(current.tools[0].reason).toBe('Missing');
  expect(openLoans(current).get('01')?.worker).toBe('Crew A');
  expect(() =>
    handoff(current, current.tools[0], 'Other', out, false),
  ).toThrow();
});
test('a stale sheet head fails before writing, and rotation addresses the exact previous ID', () => {
  const head = {namedRangeId: 'previous', range: {endRowIndex: 11}};
  expect(() => rotateHead(head, 12, 9)).toThrow('Conflict');
  expect(rotateHead(head, 12, 10)).toMatchObject([
    {deleteNamedRange: {namedRangeId: 'previous'}},
    {
      addNamedRange: {
        namedRange: {
          name: 'Klikeraj_Inventory_Head',
          range: {startRowIndex: 12, endRowIndex: 13},
        },
      },
    },
  ]);
});

test('supports an empty register and retains its photo folder without a placeholder tool', () => {
  const values = tableRows([], 'folder-000001', {});
  const result = parseSheet({valueRanges: [{values}]}, 'folder-000001');
  expect(result.data.tools).toEqual([]);
  expect(result.folder).toBe('folder-000001');
  expect(() => parseSheet({valueRanges: [{values}]})).toThrow();
  expect(
    sheetId(
      'https://docs.google.com/spreadsheets/d/example-file-001/edit?pli=1&gid=0#gid=0',
    ),
  ).toBe('example-file-001');
  expect(() =>
    sheetId('https://example.com/spreadsheets/d/example-file-001/edit'),
  ).toThrow();
});

test('only writes to the selected Inventory tab when another tab has ID zero', () => {
  const updates = sheetUpdates(
    upgrade(start),
    'folder-000001',
    {},
    1000,
    0,
    false,
    12,
  );
  expect(updates).toMatchObject([
    {updateCells: {start: {sheetId: 12}}},
    {autoResizeDimensions: {dimensions: {sheetId: 12}}},
  ]);
  expect(rotateHead(undefined, 2, undefined, 12)).toMatchObject([
    {addNamedRange: {namedRange: {range: {sheetId: 12}}}},
  ]);
});
