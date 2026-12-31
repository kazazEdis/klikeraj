import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import Icon from '../Icon';
import {configured} from '../google';
import {useLocale} from '../locale';
import {DriveStatus} from './DriveStatus';
import {driveLink} from './gate';
import {begin, disconnect, prepare, useDrive} from './session';
import './account.css';

// The header button and its dialog. Klikeraj has no accounts of its own, so
// the dialog says whose storage this is before Google opens.
export default function Account() {
  const {t} = useLocale();
  const drive = useDrive();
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
      : drive.error
        ? 'Sync paused'
        : 'Synced'
    : 'Log in';
  return (
    <>
      <button
        className={drive.signedIn ? undefined : 'account-login'}
        title={t(drive.signedIn ? 'Google Drive' : 'Log in')}
        aria-label={
          drive.signedIn ? t('Google Drive') + ' · ' + t(label) : undefined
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
  return (
    <>
      <p>
        {t(
          'Log in to keep your ledgers in your Google Drive and open them on your other devices.',
        )}
      </p>
      <ul>
        <li>
          <b>{t('We do not get your data.')}</b>{' '}
          {t(
            'Klikeraj has no user accounts and no database. Your ledgers go from this browser straight to your Drive.',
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
      <p>{t('Counters, signed loans and inventories are not included.')}</p>
      <details>
        <summary>{t('What is saved where?')}</summary>
        <p>
          <b>{t('In your Drive')}</b>
          <br />
          {t(
            'A folder named Klikeraj with your ledgers, their history and photos. Anyone you give access to that folder can read them.',
          )}
        </p>
        <p>
          <b>{t('In this browser')}</b>
          <br />
          {t(
            'A copy of the same ledgers, and your Google email address so that the same account is used next time.',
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
      <p>
        {t(
          'Your ledgers are in this browser and in your Drive. Klikeraj does not receive them. Counters, signed loans and inventories are not included.',
        )}
      </p>
      <label className="account-check">
        <input
          type="checkbox"
          checked={clear}
          onChange={(e) => setClear(e.target.checked)}
        />
        <span>
          {t('Also remove the synced ledgers from this browser')}
          <small>
            {t(
              'Use this on a shared computer. Ledgers with changes that are not in your Drive yet stay here.',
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
