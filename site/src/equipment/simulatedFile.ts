import {createHash} from 'node:crypto';
import {vi} from 'vitest';

interface Stored {
  name: string;
  mimeType: string;
  parent?: string;
  owner: string;
  editors: Set<string>;
  properties: Record<string, string>;
  body: Uint8Array;
  previous?: Uint8Array;
  etag: string;
}
type Hook = () => Promise<unknown>;
const text = new TextDecoder('latin1');

// Answers the requests that a shared inventory file needs, the way real Drive
// did in tests on 2026-12-31. The token is the name of the account. What Drive
// does between two accounts is an assumption. Only for tests.
export class SimulatedFile {
  files = new Map<string, Stored>();
  // Saves of a file that already exists.
  writes = 0;
  refused = 0;
  // Each runs once: before the next save arrives, or after it was stored.
  before?: Hook;
  after?: Hook;
  // The next save is stored, but its answer gets lost.
  lost = false;
  // The next save never arrives.
  dropped = false;
  revoked = false;
  // Google stops refusing outdated saves.
  careless = false;
  // The next downloads return the content from before the latest save.
  behind = 0;
  private count = 0;

  constructor() {
    vi.stubGlobal('fetch', (url: string, options?: RequestInit) =>
      this.answer(new URL(url), options),
    );
  }
  private store(id: string, body: Uint8Array) {
    const file = this.files.get(id)!;
    Object.assign(file, {body, previous: file.body, etag: `"${++this.count}"`});
  }
  private add(owner: string, metadata: any, body: Uint8Array) {
    const {name, mimeType, parents} = metadata;
    const kind = mimeType.endsWith('folder')
      ? 'folder'
      : mimeType === 'image/jpeg'
        ? 'photo'
        : 'shared';
    const id = kind + String(++this.count).padStart(10, '0');
    this.files.set(id, {
      ...{name, mimeType, owner, body, etag: `"${this.count}"`},
      ...{parent: parents?.[0], editors: new Set(), properties: {}},
    });
    return Response.json({id});
  }
  private may(who: string, file: Stored): boolean {
    const parent = file.parent && this.files.get(file.parent);
    return (
      file.owner === who ||
      file.editors.has(who) ||
      (!!parent && this.may(who, parent))
    );
  }
  private async answer(url: URL, options: RequestInit = {}) {
    const {method = 'GET', body} = options;
    const headers = new Headers(options.headers);
    const who = headers.get('Authorization')!.replace('Bearer ', '');
    const upload = url.pathname.startsWith('/upload/');
    const [, version, , id, part, grant] = url.pathname
      .replace('/upload', '')
      .slice(1)
      .split('/');
    if (this.revoked) return new Response(null, {status: 403});
    const bytes = async () =>
      new Uint8Array(await (body as Blob).arrayBuffer());

    if (!id && method === 'POST') {
      const raw = await bytes();
      if (!upload)
        return this.add(who, JSON.parse(new TextDecoder().decode(raw)), raw);
      const plain = text.decode(raw);
      const [, boundary] = (body as Blob).type.split('boundary=');
      const start = plain.indexOf('\r\n\r\n') + 4;
      const middle = plain.indexOf('\r\n--' + boundary, start);
      const content = plain.indexOf('\r\n\r\n', middle) + 4;
      const end = plain.lastIndexOf('\r\n--' + boundary);
      const metadata = new TextDecoder().decode(raw.slice(start, middle));
      return this.add(who, JSON.parse(metadata), raw.slice(content, end));
    }
    if (url.pathname.endsWith('/about'))
      return Response.json({user: {emailAddress: who}});
    if (!id && method === 'GET')
      return Response.json({
        files: [...this.files]
          .filter(([, x]) => x.owner === who && x.mimeType.endsWith('gzip'))
          .map(([id, {name, editors, properties}]) => ({
            ...{id, name, shared: editors.size > 0, appProperties: properties},
            modifiedTime: '2027-01-02T08:00:00.000Z',
          })),
      });
    const file = this.files.get(id);
    if (!file || !this.may(who, file)) return new Response(null, {status: 404});

    if (part === 'permissions') {
      if (file.owner !== who) return new Response(null, {status: 403});
      if (method === 'POST') {
        const {emailAddress} = JSON.parse(String(body));
        file.editors.add(emailAddress);
        return Response.json({id: emailAddress, type: 'user', role: 'writer'});
      }
      if (method === 'DELETE') {
        file.editors.delete(decodeURIComponent(grant));
        return new Response(null, {status: 204});
      }
      return Response.json({
        permissions: [...file.editors].map((emailAddress) => ({
          ...{id: emailAddress, emailAddress, type: 'user', role: 'writer'},
        })),
      });
    }
    if (method === 'DELETE') {
      if (file.owner !== who) return new Response(null, {status: 403});
      this.files.delete(id);
      for (const [key, x] of this.files)
        if (x.parent === id && x.owner === who) this.files.delete(key);
      return new Response(null, {status: 204});
    }
    if (method === 'PATCH') {
      const {appProperties, writersCanShare, name} = JSON.parse(String(body));
      if (name) file.name = name;
      for (const [key, value] of Object.entries(appProperties ?? {}))
        if (value === null) delete file.properties[key];
        else file.properties[key] = String(value);
      file.etag = `"${++this.count}"`;
      return Response.json({id, writersCanShare});
    }
    if (method === 'PUT' && upload && version === 'v2') {
      const content = await bytes();
      const run = this.before;
      this.before = undefined;
      await run?.();
      if (this.dropped) {
        this.dropped = false;
        throw new TypeError('Failed to fetch');
      }
      // Drive checks the condition and saves in one step.
      if (!this.careless && headers.get('If-Match') !== file.etag) {
        this.refused++;
        return new Response(null, {status: 412});
      }
      this.store(id, content);
      this.writes++;
      const follow = this.after;
      this.after = undefined;
      await follow?.();
      if (!this.lost) return Response.json({id});
      this.lost = false;
      throw new TypeError('Failed to fetch');
    }
    if (method !== 'GET') throw Error('Not simulated: ' + method + ' ' + url);
    if (version === 'v2')
      return Response.json({
        ...{id, etag: file.etag},
        sha256Checksum: createHash('sha256').update(file.body).digest('hex'),
        properties: Object.entries(file.properties).map(([key, value]) => ({
          ...{key, value},
        })),
      });
    if (url.searchParams.get('alt') === 'media') {
      const old = file.previous && this.behind > 0 && this.behind--;
      const content = old ? file.previous! : file.body;
      return new Response(content.slice(), {
        headers: {'Content-Type': file.mimeType},
      });
    }
    return Response.json({
      ...{ownedByMe: file.owner === who, trashed: false},
      mimeType: file.mimeType,
      capabilities: {canEdit: true, canAddChildren: true},
    });
  }
}
