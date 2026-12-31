import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import Icon from '../Icon';
import {configured} from '../google';
import {useLocale} from '../locale';
import {useLogin} from '../login';
import {DriveStatus} from './DriveStatus';
import {driveLink} from './gate';
import {begin, disconnect, prepare, useDrive} from './session';
import './account.css';

// The header button and its dialog. Klikeraj has no accounts of its own, so
// the dialog says whose storage this is before Google opens.
export default function Account() {
  const {t} = useLocale();
  const drive = useDrive();
  const login = useLogin();
  // The login address opens the dialog itself, once.
  const [open, show] = useState(driveLink && configured);
  useEffect(() => {
    if (!open) return;
    if (!drive.ready) void prepare();
    const url = new URL(location.href);
    if (!url.searchParams.has('drive')) return;
    url.searchParams.delete('drive');
    history.replaceState(history.state, '', url);
  }, [open]);
  if (!configured) return null;
  const label = drive.signedIn
    ? drive.busy
      ? 'Syncing…'
      : drive.error || login.paused
        ? 'Sync paused'
        : 'Synced'
    : login.token
      ? 'Connected'
      : 'Log in';
  return (
    <>
      <button
        className={label === 'Log in' ? 'account-login' : undefined}
        title={t(label === 'Log in' ? label : 'Google Drive')}
        aria-label={
          label === 'Log in' ? undefined : t('Google Drive') + ' · ' + t(label)
        }
        onClick={() => show(true)}
      >
        <Icon name="cloud" />
        <span>{t(label)}</span>
      </button>
      {open && (
        <Dialog close={() => show(false)}>
          {drive.account ? (
            <Connected />
          ) : (
            <Welcome close={() => show(false)} />
          )}
        </Dialog>
      )}
    </>
  );
}
function Dialog({
  close,
  children,
}: {
  close: () => void;
  children: React.ReactNode;
}) {
  const {t} = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  // Outside the header, whose small buttons have their own styles.
  return createPortal(
    <dialog
      ref={ref}
      aria-label={t('Your own Google Drive')}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section className="account">
        <div className="row">
          <h2>{t('Your own Google Drive')}</h2>
          <button aria-label={t('Close')} onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </section>
    </dialog>,
    document.body,
  );
}
function Welcome({close}: {close: () => void}) {
  const {t, lang} = useLocale();
  const drive = useDrive();
  const login = useLogin();
  return (
    <>
      {login.token && (
        <p role="status">
          {t('Your Google Sheet is connected. Your other records are not in Drive yet.')}
        </p>
      )}
      <p>
        {t(
          'Log in to keep your ledgers and inventories in your Google Drive and open them on your other devices.',
        )}
      </p>
      <ul>
        <li>
          <b>{t('We do not get your data.')}</b>{' '}
          {t(
            'Klikeraj has no user accounts and no database. Your records go from this browser straight to your Drive.',
          )}
        </li>
        <li>
          <b>{t('Google will ask for one permission.')}</b>{' '}
          {t(
            'It covers only the files you use with Klikeraj. It does not open the rest of your Drive.',
          )}
        </li>
        <li>
          <b>{t('It is optional.')}</b>{' '}
          {t('Everything works without it, and you can log out at any time.')}
        </li>
      </ul>
      <p>
        {t(
          'An inventory linked to a Google Sheet stays there and uses the same login. Counters and signed loans are not included.',
        )}
      </p>
      <details>
        <summary>{t('What is saved where?')}</summary>
        <p>
          <b>{t('In your Drive')}</b>
          <br />
          {t(
            'A folder named Klikeraj with your ledgers and inventories, their history and photos. Anyone you give access to that folder can read them.',
          )}
        </p>
        <p>
          <b>{t('In this browser')}</b>
          <br />
          {t(
            'A copy of the same records, and your Google email address so that the same account is used next time.',
          )}
        </p>
        <p>
          <b>{t('Staying logged in')}</b>
          <br />
          {t(
            'You log in again after about an hour or when you reload the page. Changes made while logged out wait in this browser.',
          )}
        </p>
        <a href={lang === 'hr' ? '/hr/privacy/' : '/privacy/'}>
          {t('Privacy policy')}
        </a>
      </details>
      {drive.error && <p role="alert">{t(drive.error)}</p>}
      <div className="account-actions">
        <button
          className="primary"
          disabled={!drive.ready || drive.busy}
          onClick={() => void begin()}
        >
          {t(drive.busy ? 'Working…' : 'Continue with Google')}
        </button>
        <button onClick={close}>{t('Not now')}</button>
      </div>
    </>
  );
}
function Connected() {
  const {t} = useLocale();
  const drive = useDrive();
  const login = useLogin();
  const [clear, setClear] = useState(false);
  const [failed, fail] = useState(false);
  return (
    <>
      <p>
        {drive.account}
        {drive.folder && (
          <>
            <br />
            <a
              target="_blank"
              rel="noreferrer"
              href={'https://drive.google.com/drive/folders/' + drive.folder}
            >
              {t('See your files in Google Drive')} ↗
            </a>
          </>
        )}
      </p>
      <DriveStatus />
      {drive.signedIn && login.paused && (
        <p role="alert">
          {t(
            'The open inventory is not syncing with its Google Sheet. Its page says why.',
          )}
        </p>
      )}
      <p>
        {t(
          'Your ledgers and inventories are in this browser and in your Drive. Klikeraj does not receive them. An inventory linked to a Google Sheet stays there and uses the same login. Counters and signed loans are not included.',
        )}
      </p>
      <label className="account-check">
        <input
          type="checkbox"
          checked={clear}
          onChange={(e) => setClear(e.target.checked)}
        />
        <span>
          {t('Also remove the synced records from this browser')}
          <small>
            {t(
              'Use this on a shared computer. Records with changes that are not in your Drive yet stay here. So do inventories linked to a Google Sheet.',
            )}
          </small>
        </span>
      </label>
      <button
        disabled={drive.busy}
        onClick={() => {
          fail(false);
          disconnect(clear).catch(() => fail(true));
        }}
      >
        {t('Log out')}
      </button>
      <a
        target="_blank"
        rel="noreferrer"
        href="https://myaccount.google.com/connections"
      >
        {t('Withdraw the permission at Google too')} ↗
      </a>
      {failed && <p role="alert">{t('Unable to save on this device.')}</p>}
    </>
  );
}
