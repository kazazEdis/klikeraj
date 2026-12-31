import {isObject} from '../model';
import {request} from '../google';

// The files Klikeraj keeps in one visible folder of the user's own Drive.
export type Kind = 'folder' | 'ledger' | 'inventory' | 'photo';
export interface File {
  id: string;
  sum: string;
  trashed: boolean;
  kind: Kind;
  // The ledger or inventory that the file belongs to.
  ledger: string;
  // The hash of a photo.
  hash: string;
  deleted: boolean;
}
export interface Drive {
  list(): Promise<File[]>;
  folder(): Promise<string>;
  download(id: string): Promise<Blob>;
  // The checksum of the stored content, to notice another device's upload.
  sum(id: string): Promise<string>;
  upload(file: {
    id?: string;
    name: string;
    folder: string;
    kind: Kind;
    ledger: string;
    hash?: string;
    body: Blob;
  }): Promise<{id: string; sum: string}>;
  // `deleted` tells other devices that the ledger itself was deleted.
  trash(id: string, deleted: boolean): Promise<void>;
}
const files = 'https://www.googleapis.com/drive/v3/files';
const mark = 'klikerajSync';
const valid = /^[\w-]{10,150}$/;
const kinds: Kind[] = ['folder', 'ledger', 'inventory', 'photo'];

export function connect(token: string): Drive {
  async function send(url: string, method: string, body: object) {
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw Error(String(response.status));
    return response;
  }
  const checked = (raw: unknown) => {
    if (!isObject(raw) || typeof raw.id !== 'string' || !valid.test(raw.id))
      throw Error('Response');
    return {
      id: raw.id,
      sum: typeof raw.md5Checksum === 'string' ? raw.md5Checksum : '',
    };
  };
  return {
    async list() {
      const found: File[] = [];
      let page = '';
      do {
        const query = new URLSearchParams({
          q:
            "appProperties has { key='" +
            mark +
            "' and value='1' } and 'me' in owners",
          fields:
            'nextPageToken,incompleteSearch,files(id,md5Checksum,trashed,appProperties)',
          pageSize: '1000',
          ...(page && {pageToken: page}),
        });
        const result: unknown = await (
          await request(token, files + '?' + query)
        ).json();
        // A partial list would look like missing files.
        if (
          !isObject(result) ||
          !Array.isArray(result.files) ||
          result.incompleteSearch
        )
          throw Error('Response');
        for (const raw of result.files) {
          const props = isObject(raw?.appProperties) ? raw.appProperties : {};
          const kind = kinds.find((x) => x === props.kind);
          if (!kind) continue;
          found.push({
            ...checked(raw),
            kind,
            trashed: raw.trashed === true,
            ledger: String(props.ledger ?? ''),
            hash: String(props.hash ?? ''),
            deleted: props.deleted === '1',
          });
        }
        page =
          typeof result.nextPageToken === 'string' ? result.nextPageToken : '';
      } while (page);
      return found;
    },
    async folder() {
      const response = await send(files + '?fields=id', 'POST', {
        name: 'Klikeraj',
        mimeType: 'application/vnd.google-apps.folder',
        appProperties: {[mark]: '1', kind: 'folder'},
      });
      return checked(await response.json()).id;
    },
    async download(id) {
      return (await request(token, files + '/' + id + '?alt=media')).blob();
    },
    async sum(id) {
      const response = await request(
        token,
        files + '/' + id + '?fields=id,md5Checksum',
      );
      return checked(await response.json()).sum;
    },
    async upload({id, name, folder, kind, ledger, hash, body}) {
      const start = await fetch(
        files.replace('/drive/', '/upload/drive/') +
          (id ? '/' + id : '') +
          '?uploadType=resumable&fields=id,md5Checksum',
        {
          method: id ? 'PATCH' : 'POST',
          headers: {
            Authorization: 'Bearer ' + token,
            'Content-Type': 'application/json',
            'X-Upload-Content-Type': body.type,
            'X-Upload-Content-Length': String(body.size),
          },
          body: JSON.stringify({
            name,
            ...(!id && {
              parents: [folder],
              appProperties: {
                [mark]: '1',
                kind,
                ledger,
                ...(hash && {hash}),
              },
            }),
          }),
          signal: AbortSignal.timeout(30000),
        },
      );
      if (!start.ok) throw Error(String(start.status));
      const target = start.headers.get('Location') ?? '';
      if (new URL(target).origin !== 'https://www.googleapis.com')
        throw Error('Response');
      const response = await fetch(target, {
        method: 'PUT',
        body,
        signal: AbortSignal.timeout(180000),
      });
      if (!response.ok) throw Error(String(response.status));
      return checked(await response.json());
    },
    async trash(id, deleted) {
      await send(files + '/' + id + '?fields=id', 'PATCH', {
        trashed: true,
        ...(deleted && {appProperties: {deleted: '1'}}),
      });
    },
  };
}
