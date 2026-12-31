import {isObject} from '../model';
import {request} from '../google';
import {digest} from './digest';

// The files Klikeraj keeps in one visible folder of the user's own Drive.
export type Kind = 'folder' | 'ledger' | 'inventory' | 'photo';
export interface File {
  id: string;
  sum: string;
  // The SHA-256 of the content, empty if Drive has none.
  sha: string;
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
  // Fails with 'Changed' when the content is not the listed one.
  download(file: File): Promise<Blob>;
  // `old` is the listed file to replace. Fails with 'Changed', and writes
  // nothing, when another device has saved the file since it was listed.
  upload(file: {
    old?: File;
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
// Only the older interface refuses a save based on an outdated version. Google
// does not document it. Version 3 ignores the condition and overwrites.
const older = 'https://www.googleapis.com/drive/v2/files';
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
  async function replace(old: File, title: string, body: Blob) {
    const now: unknown = await (
      await request(token, older + '/' + old.id + '?fields=id,etag,md5Checksum')
    ).json();
    const {id, sum} = checked(now);
    if (!isObject(now) || typeof now.etag !== 'string' || !now.etag)
      throw Error('Response');
    if (sum !== old.sum) throw Error('Changed');
    const boundary = 'klikeraj' + crypto.randomUUID();
    const response = await fetch(
      older.replace('/drive/', '/upload/drive/') +
        '/' +
        id +
        '?uploadType=multipart&fields=id,md5Checksum',
      {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'multipart/related; boundary=' + boundary,
          // Drive refuses the save if anything happened to the file since.
          'If-Match': now.etag,
        },
        body: new Blob([
          '--' +
            boundary +
            '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
            JSON.stringify({title}) +
            '\r\n--' +
            boundary +
            '\r\nContent-Type: ' +
            body.type +
            '\r\n\r\n',
          body,
          '\r\n--' + boundary + '--\r\n',
        ]),
        signal: AbortSignal.timeout(180000),
      },
    );
    if (response.status === 412) throw Error('Changed');
    if (!response.ok) throw Error(String(response.status));
    return checked(await response.json());
  }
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
            'nextPageToken,incompleteSearch,files(id,md5Checksum,sha256Checksum,trashed,appProperties)',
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
            sha:
              typeof raw.sha256Checksum === 'string' ? raw.sha256Checksum : '',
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
    async download({id, sha}) {
      const blob = await (
        await request(token, files + '/' + id + '?alt=media')
      ).blob();
      // Merging an old copy into a new version would undo someone's change.
      if (sha && (await digest(blob)) !== sha) throw Error('Changed');
      return blob;
    },
    async upload({old, name, folder, kind, ledger, hash, body}) {
      if (old) return replace(old, name, body);
      const start = await fetch(
        files.replace('/drive/', '/upload/drive/') +
          '?uploadType=resumable&fields=id,md5Checksum',
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + token,
            'Content-Type': 'application/json',
            'X-Upload-Content-Type': body.type,
            'X-Upload-Content-Length': String(body.size),
          },
          body: JSON.stringify({
            name,
            parents: [folder],
            appProperties: {
              [mark]: '1',
              kind,
              ledger,
              ...(hash && {hash}),
            },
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
