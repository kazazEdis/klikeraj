import {vi} from 'vitest';

// Answers the requests that a shared Google Sheet needs. A batch applies
// completely or not at all, as Google documents. Only for tests.
export class SimulatedSheet {
  version = 1;
  cells: string[][] = [];
  head?: {namedRangeId: string; name: string; range: object};
  folder?: string;
  writes = 0;
  // Each runs once: before the next batch arrives, or after it was saved.
  before?: () => Promise<unknown>;
  after?: () => Promise<unknown>;
  // The next batch is saved, but its answer gets lost.
  lost = false;
  revoked = false;
  // People with access to the sheet.
  members: string[] = [];
  private count = 0;

  constructor() {
    vi.stubGlobal('fetch', (url: string, options?: RequestInit) =>
      this.answer(new URL(url), options),
    );
  }
  private id = (kind: string) => kind + String(++this.count).padStart(10, '0');

  private batch(requests: any[]) {
    let {head, folder} = this;
    const cells = this.cells.map((row) => [...row]);
    for (const request of requests) {
      const [[kind, value]] = Object.entries<any>(request);
      if (kind === 'deleteNamedRange') {
        if (head?.namedRangeId !== value.namedRangeId) return false;
        head = undefined;
      } else if (kind === 'addNamedRange') {
        if (head) return false;
        head = {...value.namedRange, namedRangeId: this.id('range')};
      } else if (kind === 'createDeveloperMetadata')
        folder = value.developerMetadata.metadataValue;
      else if (kind === 'updateCells') {
        const {rowIndex, columnIndex} = value.start;
        value.rows.forEach((row: any, y: number) => {
          const target = (cells[rowIndex + y] ??= []);
          row.values.forEach((cell: any, x: number) => {
            target[columnIndex + x] = cell.userEnteredValue.stringValue;
          });
        });
      } else if (kind !== 'autoResizeDimensions')
        throw Error('Not simulated: ' + kind);
    }
    Object.assign(this, {head, folder, cells, version: this.version + 1});
    this.writes++;
    return true;
  }
  private async answer(url: URL, options: RequestInit = {}) {
    const {method = 'GET', body} = options;
    const {pathname, searchParams} = url;
    if (this.revoked) return new Response(null, {status: 403});
    const json = async () => JSON.parse(await (body as Blob).text());
    if (pathname.startsWith('/upload/'))
      return Response.json({id: this.id('photo')});
    if (url.host === 'sheets.googleapis.com') {
      if (method === 'POST' && !pathname.endsWith(':batchUpdate'))
        return Response.json({spreadsheetId: this.id('sheet')});
      if (method === 'POST') {
        const {requests} = await json();
        const run = this.before;
        this.before = undefined;
        await run?.();
        if (!this.batch(requests)) return new Response(null, {status: 400});
        const follow = this.after;
        this.after = undefined;
        await follow?.();
        if (!this.lost) return Response.json({});
        this.lost = false;
        throw new TypeError('Failed to fetch');
      }
      if (pathname.endsWith('/values:batchGet'))
        return Response.json({valueRanges: [{values: this.cells}]});
      return Response.json({
        sheets: [
          {
            properties: {
              ...{sheetId: 0, title: 'Inventory'},
              gridProperties: {rowCount: 1000, columnCount: 26},
            },
          },
        ],
        ...(this.head && {namedRanges: [this.head]}),
        ...(this.folder && {
          developerMetadata: [
            {metadataKey: 'KlikerajPhotoFolder', metadataValue: this.folder},
          ],
        }),
      });
    }
    if (pathname.endsWith('/permissions'))
      return Response.json({
        permissions: this.members.map((emailAddress) => ({
          ...{id: emailAddress, emailAddress, type: 'user', role: 'writer'},
        })),
      });
    if (method === 'POST') return Response.json({id: this.id('folder')});
    if (searchParams.get('fields') === 'version')
      return Response.json({version: String(this.version)});
    return Response.json({
      ...{ownedByMe: true, trashed: false},
      mimeType:
        'application/vnd.google-apps.' +
        (pathname.includes('/sheet') ? 'spreadsheet' : 'folder'),
      capabilities: {canEdit: true, canAddChildren: true},
    });
  }
}
