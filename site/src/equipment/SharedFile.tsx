import {useEffect, useState} from 'react';
import {useLocale} from '../locale';
import {client, configured, loadGoogle, signIn} from './google';
import {fileAt} from './access';
import {move, openFile, stopSharing} from './moves';
import {Merge} from './Recovery';
import {backup} from './storage';
import type {Actions} from './Transactions';
import {Backups} from './Transfers';
import type {OwnerSession} from './useOwnerSession';

type Session = {
  token: string;
  setToken: (token: string) => void;
  hint: OwnerSession['hint'];
};
function LogIn({run, setToken, hint}: Session & Pick<Actions, 'run'>) {
  const {t} = useLocale();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (configured)
      loadGoogle().then(
        () => setReady(true),
        () => {},
      );
  }, []);
  return (
    <button
      className="primary"
      disabled={!ready}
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

// Starts sharing: from this browser, from the owner's Drive or from a sheet.
export function ShareFile(props: Actions & Session) {
  const {data, run, commit, token} = props;
  const {t} = useLocale();
  const sheet = !!data.link;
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
        <button
          className="primary"
          onClick={() =>
            run(async () => {
              if (
                sheet &&
                !confirm(t('Move this inventory from the sheet to a file?'))
              )
                return;
              await commit(await move(token, data, 'file'));
            }, 'Could not move the inventory. Nothing changed here.')
          }
        >
          {t(sheet ? 'Move to a shared file' : 'Share through Google Drive')}
        </button>
      ) : (
        <LogIn {...props} />
      )}
    </>
  );
}

// The place of an inventory that is shared through a file.
export function SharedFile({
  drive,
  suggested,
  ...props
}: Actions & Session & {drive: boolean; suggested?: string}) {
  const {data, run, commit, token, setToken} = props;
  const {t, lang} = useLocale();
  const {link} = data;
  const other = fileAt(suggested);
  if (!token) return <LogIn {...props} />;
  if (!link)
    return (
      <button
        className="primary"
        onClick={() =>
          run(async () => {
            const found = await openFile(token, other);
            if (data.tools.length) {
              if (
                !confirm(
                  t('Replace this register? A backup will download first.'),
                )
              )
                return;
              await backup(data);
            }
            await commit(
              {...data, ...found.data, link: found.link, dirty: false},
              found.photos,
            );
          }, 'Could not open the shared inventory. Check your connection and account.')
        }
      >
        {t('Open the shared inventory')}
      </button>
    );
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
      <Merge {...props} />
      <Backups id={link.id} run={run} />
      <button
        onClick={() =>
          run(async () => {
            if (
              !confirm(
                t(
                  'Move this inventory to a new Google Sheet? The shared file stays in your Drive, but it no longer updates.',
                ),
              )
            )
              return;
            await commit(await move(token, data));
          }, 'Could not move the inventory. Nothing changed here.')
        }
      >
        {t('Move to a Google Sheet')}
      </button>
      <button
        onClick={() =>
          run(async () => {
            if (
              !confirm(
                t(
                  'Stop sharing this inventory? The items stay in this browser. The shared file stays in your Drive, but it no longer updates.',
                ),
              )
            )
              return;
            await commit(await stopSharing(token, data));
          }, 'Could not move the inventory. Nothing changed here.')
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
