import {useEffect, useState} from 'react';
import {useLocale} from '../locale';
import {readState as readSync} from '../sync/ledgers';
import {syncNow} from '../sync/session';
import {addressOf, fileAt} from './access';
import {movedTo} from './DrivePanels';
import {inventoryId} from './inventories';
import {client, configured, loadGoogle, signIn} from './google';
import {undo, move, openAt, sharedFiles, stopSharing} from './moves';
import type {State} from './register';
import {backup, readState} from './storage';
import type {Actions} from './Transactions';
import {Backups} from './Transfers';
import type {OwnerSession} from './useOwnerSession';

type Session = {
  token: string;
  setToken: (token: string) => void;
  hint: OwnerSession['hint'];
};
export const sameItem =
  'A coworker changed the same item. Open Google Drive here and load the latest shared inventory. Your copy downloads first.';
export const fileTexts = {
  'Same item': sameItem,
  Conflict: 'The shared inventory changed. Choose Refresh and try again.',
  Layout: 'Cannot read the shared inventory file. Nothing was replaced.',
  '403': 'Google denied access. Check the account you logged in with.',
  '404':
    'The shared file is not available. Check the account you logged in with.',
  Unavailable:
    'The shared file is not available. Check the account you logged in with.',
  'Not synced':
    'Could not get the latest changes from your other devices. Check your connection and the login at the top, and try again.',
  Moved:
    'This inventory was moved to another place. Choose Stop sharing here, then open it in its new place.',
  Newer:
    'Newer changes arrived from your other device. Close this window, check them and try again.',
};
const sheetTexts = Object.fromEntries(
  ['403', '404', 'Unavailable', 'Owner only'].map((reason) => [
    reason,
    'Your Google login cannot open this sheet. Log in with the account that owns it.',
  ]),
);
// Another device may have added handoffs or moved the inventory already. A
// second move would split it.
export async function settled(data: State, stopping = false) {
  await syncNow();
  if ((await readState()).revision !== data.revision) throw Error('Newer');
  const known = (await readSync())?.inventories?.[inventoryId];
  const place = movedTo(addressOf(data.link), known);
  // Both devices may stop sharing.
  if (place || (place === '' && !stopping)) throw Error('Newer');
}
const moveFailed = 'Could not move the inventory. Nothing changed here.';
const openFailed =
  'Could not open the shared inventory. Check your connection and account.';

function LogIn({run, setToken, hint}: Session & Pick<Actions, 'run'>) {
  const {t} = useLocale();
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(
    'loading',
  );
  useEffect(() => {
    if (configured && status === 'loading')
      loadGoogle().then(
        () => setStatus('ready'),
        () => setStatus('failed'),
      );
  }, [status]);
  if (!configured)
    return (
      <p role="status">
        {t(
          'Google sync is unavailable on this site. You can still save locally and export a backup.',
        )}
      </p>
    );
  if (status === 'failed')
    return (
      <button onClick={() => setStatus('loading')}>
        {t('Retry Google sign-in')}
      </button>
    );
  return (
    <button
      className="primary"
      disabled={status === 'loading'}
      onClick={() =>
        run(async () => {
          const {resume, account} = hint();
          setToken(await signIn(client, resume, account));
        }, 'Sign-in failed or cancelled. Allow pop-ups and try again.')
      }
    >
      {t('Sign in with Google')}
    </button>
  );
}

// Opens the inventory at an address and never drops local changes quietly.
function Open({
  data,
  run,
  commit,
  token,
  address,
  label,
  primary,
  other,
}: Actions & {
  token: string;
  address: string;
  label: string;
  primary?: boolean;
  // Another inventory than this browser has, so the other devices come first.
  other?: boolean;
}) {
  const {t} = useLocale();
  return (
    <button
      className={primary ? 'primary' : undefined}
      onClick={() =>
        run(
          async () => {
            if (other) await settled(data);
            const {state, photos, loses} = await openAt(token, data, address);
            if (loses) {
              if (
                !confirm(
                  t(
                    'Changes saved only in this browser are not in the shared inventory. Replace them? A backup will download first.',
                  ),
                )
              )
                return;
              await backup(data);
            }
            await commit(state, photos);
          },
          openFailed,
          fileAt(address) ? fileTexts : {...fileTexts, ...sheetTexts},
        )
      }
    >
      {t(label)}
    </button>
  );
}

// Starts sharing: from this browser, from the owner's Drive or from a sheet.
export function ShareFile(props: Actions & Session & {name: string}) {
  const {data, run, commit, token} = props;
  const {t, lang} = useLocale();
  const [files, list] = useState<Awaited<ReturnType<typeof sharedFiles>>>();
  const sheet = !!data.link;
  async function start() {
    if (sheet && !confirm(t('Move this inventory from the sheet to a file?')))
      return;
    await settled(data);
    const next: State = await move(token, data, 'file', props.name);
    try {
      await commit(next);
    } catch (e) {
      await undo(token, data.link, next.link);
      throw e;
    }
  }
  return (
    <>
      <p>
        {t(
          sheet
            ? 'Keep this inventory in one file in your Google Drive instead of the sheet. The sheet stays as it is, but it no longer updates.'
            : 'Klikeraj keeps the shared inventory in one file in your Google Drive. You then invite coworkers by their Google email.',
        )}
      </p>
      {token ? (
        <>
          <button
            className="primary"
            onClick={() =>
              run(
                start,
                moveFailed,
                sheet
                  ? {
                      ...fileTexts,
                      Conflict:
                        'The sheet has newer changes. Choose Refresh and try again.',
                    }
                  : fileTexts,
              )
            }
          >
            {t(sheet ? 'Move to a shared file' : 'Share through Google Drive')}
          </button>
          {!sheet && (
            <button
              onClick={() =>
                run(
                  async () => list(await sharedFiles(token)),
                  openFailed,
                  fileTexts,
                )
              }
            >
              {t('Open an inventory I already share')}
            </button>
          )}
          {files && !files.length && (
            <p role="status">
              {t('No shared inventory was found in this Google account.')}
            </p>
          )}
          {files?.map((x) => (
            <Open
              key={x.id}
              other
              {...props}
              address={addressOf({id: x.id, place: 'file'})}
              label={
                x.name +
                ' · ' +
                t('Last changed') +
                ' ' +
                new Date(x.modifiedTime).toLocaleString(lang) +
                (x.shared ? ' · ' + t('Shared with coworkers') : '')
              }
            />
          ))}
        </>
      ) : (
        <LogIn {...props} />
      )}
    </>
  );
}

// The place of an inventory that is shared through a file. `moved` is the
// address that another device of the owner chose since.
export function SharedFile({
  drive,
  moved,
  ...props
}: Actions & Session & {drive: boolean; moved?: string}) {
  const {data, run, commit, token, setToken} = props;
  const {t, lang} = useLocale();
  const {link} = data;
  if (!token)
    return (
      <>
        <LogIn {...props} />
        {link?.place && (
          <button
            onClick={() =>
              run(async () => {
                if (
                  confirm(
                    t(
                      'Unlink this device only if the shared file is gone. Coworkers with access could still save there. The items stay in this browser. Continue?',
                    ),
                  )
                )
                  await commit({...data, link: undefined, dirty: true});
              })
            }
          >
            {t('Unlink on this device')}
          </button>
        )}
      </>
    );
  // Follow the other device first. Any other choice would split the inventory.
  if (moved)
    return (
      <>
        <Open
          {...props}
          primary
          address={moved}
          label={
            fileAt(moved)
              ? 'Open the shared inventory'
              : 'Load from Google Sheets'
          }
        />
        <button onClick={() => setToken('')}>{t('End Google session')}</button>
      </>
    );
  if (!link) return null;
  // The old file stays closed only if this browser keeps the result.
  async function close(leave: () => Promise<State>) {
    const next = await leave();
    try {
      await commit(next);
    } catch (e) {
      await undo(token, link);
      throw e;
    }
  }
  return (
    <>
      <p>
        {t(
          'This inventory is shared through one file in your Google Drive. It syncs while you are logged in. Do not edit or move the file yourself.',
        )}
      </p>
      <a
        target="_blank"
        rel="noreferrer"
        href={'https://drive.google.com/drive/folders/' + link.folder}
      >
        {t('Photo folder')} ↗
      </a>
      <small>
        {t('Last transfer')} · {new Date(link.synced).toLocaleString(lang)}
      </small>
      {data.dirty && (
        <Open
          {...props}
          address={addressOf(link)}
          label="Load the latest shared inventory"
        />
      )}
      <Backups id={link.id} run={run} />
      {moved === undefined && (
        <button
          onClick={() =>
            run(
              async () => {
                if (
                  !confirm(
                    t(
                      'Move this inventory to a new Google Sheet? The shared file stays in your Drive, but it no longer updates.',
                    ),
                  )
                )
                  return;
                await settled(data);
                await close(() => move(token, data));
              },
              moveFailed,
              fileTexts,
            )
          }
        >
          {t('Move to a Google Sheet')}
        </button>
      )}
      <button
        onClick={() =>
          run(
            async () => {
              if (
                !confirm(
                  t(
                    'Stop sharing this inventory? The items stay in this browser. The shared file stays in your Drive, but it no longer updates.',
                  ),
                )
              )
                return;
              await settled(data, true);
              await close(() => stopSharing(token, data));
            },
            moveFailed,
            fileTexts,
          )
        }
      >
        {t('Stop sharing')}
      </button>
      {drive && (
        <small>
          {t('It then syncs with your own devices through your Drive folder.')}
        </small>
      )}
      <button onClick={() => setToken('')}>{t('End Google session')}</button>
    </>
  );
}
