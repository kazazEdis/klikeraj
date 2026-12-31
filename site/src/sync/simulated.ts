import {createHash} from 'node:crypto';
import {vi} from 'vitest';
import {connect, type File} from './drive';

interface Stored extends File {
  name: string;
  body: Blob;
  etag: string;
  previous?: Blob;
}
type Hook = () => Promise<unknown> | unknown;
const json = (body: object, headers?: HeadersInit) =>
  Response.json(body, {headers});

// Answers Klikeraj's requests the way real Drive did in tests on 2026-12-31.
// Version 2 refuses a save with an outdated etag with 412, and version 3
// ignores the condition. Only for tests.
export class SimulatedDrive {
  files = new Map<string, Stored>();
  uploads = 0;
  refused = 0;
  // Each runs once: before Klikeraj asks for the version, and after that but
  // before its save arrives.
  before?: Hook;
  during?: Hook;
  // The next save arrives, but its answer gets lost.
  lost = false;
  // Downloads return the content from before the latest save.
  behind = false;
  // Kinds of files that fail to download.
  broken?: File['kind'];
  private count = 0;
  private started = new Map<string, {name: string; appProperties: object}>();

  constructor() {
    vi.stubGlobal('fetch', (url: string, options?: RequestInit) =>
      this.answer(new URL(url), options),
    );
  }
  connect() {
    return connect('token');
  }
  live(kind: File['kind']) {
    return [...this.files.values()].filter(
      (x) => x.kind === kind && !x.trashed,
    );
  }
  // Drive checks the condition and saves in one step.
  async put(id: string, name: string, body: Blob, condition?: string | null) {
    const file = this.files.get(id)!;
    const bytes = new Uint8Array(await body.arrayBuffer());
    if (condition && condition !== file.etag) {
      this.refused++;
      return new Response(null, {status: 412});
    }
    const hash = (kind: string) => createHash(kind).update(bytes).digest('hex');
    this.uploads++;
    Object.assign(file, {
      ...{name, body, previous: file.body, etag: '"' + ++this.count + '"'},
      ...{sum: hash('md5'), sha: hash('sha256')},
    });
    return json({id, md5Checksum: file.sum});
  }
  private async add(name: string, properties: any, body: Blob) {
    const id = 'file' + String(++this.count).padStart(8, '0');
    const {kind, ledger = '', hash = ''} = properties;
    this.files.set(id, {
      ...{id, kind, ledger, hash, name, body},
      ...{sum: '', sha: '', etag: '', trashed: false, deleted: false},
    });
    return this.put(id, name, body);
  }
  private async hook(name: 'before' | 'during') {
    const run = this[name];
    this[name] = undefined;
    await run?.();
  }
  private async answer(url: URL, options: RequestInit = {}) {
    const {method = 'GET'} = options;
    const headers = new Headers(options.headers);
    const upload = url.pathname.startsWith('/upload/');
    const [, version, , id] = url.pathname
      .replace('/upload', '')
      .slice(1)
      .split('/');
    const file = this.files.get(id);
    const type = url.searchParams.get('uploadType');

    const session = url.searchParams.get('upload_id');
    if (session) {
      const {name, appProperties} = this.started.get(session)!;
      return this.add(name, appProperties, options.body as Blob);
    }
    if (headers.get('Authorization') !== 'Bearer token')
      return new Response(null, {status: 401});
    if (id && !file) return new Response(null, {status: 404});

    if (upload && method === 'POST') {
      const key = 'session' + ++this.count;
      this.started.set(key, JSON.parse(String(options.body)));
      return json(
        {},
        {Location: url.origin + url.pathname + '?upload_id=' + key},
      );
    }
    if (upload && file && version === 'v2' && type === 'multipart') {
      const text = await (options.body as Blob).text();
      const [, boundary] = headers.get('Content-Type')!.split('boundary=');
      const [, meta, content] = text
        .split('--' + boundary)
        .map((part) => part.slice(part.indexOf('\r\n\r\n') + 4, -2));
      await this.hook('during');
      const done = await this.put(
        id,
        JSON.parse(meta).title,
        new Blob([content]),
        headers.get('If-Match'),
      );
      if (!this.lost) return done;
      this.lost = false;
      throw new TypeError('Failed to fetch');
    }
    if (upload) throw Error('Not simulated: ' + method + ' ' + url);
    if (method === 'POST') {
      const {name, appProperties} = JSON.parse(String(options.body));
      return this.add(name, appProperties, new Blob([]));
    }
    if (method === 'PATCH' && file) {
      const {trashed, appProperties} = JSON.parse(String(options.body));
      Object.assign(file, {
        ...{trashed, etag: '"' + ++this.count + '"'},
        ...(appProperties?.deleted && {deleted: true}),
      });
      return json({id});
    }
    if (url.searchParams.get('alt') === 'media' && file) {
      if (this.broken === file.kind) return new Response(null, {status: 503});
      const body = (this.behind && file.previous) || file.body;
      return new Response(await body.arrayBuffer());
    }
    if (file && version === 'v2') {
      await this.hook('before');
      return json({id, etag: file.etag, md5Checksum: file.sum});
    }
    if (file || version !== 'v3') throw Error('Not simulated: ' + url);
    return json({
      files: [...this.files.values()].map((x) => ({
        ...{id: x.id, md5Checksum: x.sum, sha256Checksum: x.sha},
        trashed: x.trashed,
        appProperties: {
          ...{kind: x.kind, ledger: x.ledger, hash: x.hash},
          ...(x.deleted && {deleted: '1'}),
        },
      })),
    });
  }
}
