import {useEffect, useState} from 'react';
import {useLocale} from '../locale';
import {
  inspectResource,
  invite,
  inviteUrl,
  teamLink,
  type Resource,
  type Resources,
} from './access';
import {erase} from './file';
import {client, configured, identity, loadGoogle, signIn} from './google';
import {digest} from '../sync/digest';
import {pickerEnabled, selectResource, selectShared} from './picker';
import type {Link} from './register';
import {tryAlone, tryAsGuest, tryTogether} from './trialSteps';

// The files of a test that was not cleaned up, for the next visit.
const leftover = 'klikeraj-drive-test';
interface Leftover {
  id: string;
  account: string;
}
interface Result {
  name: string;
  ok: boolean;
  note?: string;
}
function sample() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#2a7';
  ctx.fillRect(4, 4, 24, 24);
  return canvas.toDataURL('image/jpeg', 0.8);
}
// Another account would get the answer that the file does not exist.
const accountOf = async (token: string) => digest(await identity(token));
function readLeftover(): Leftover[] {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(leftover) ?? '[]');
    return Array.isArray(found) ? found : [];
  } catch {
    return [];
  }
}

// A page for the owner of Klikeraj, reached only through ?drivetest.
export default function Trial() {
  const {t, lang} = useLocale();
  const [invited] = useState<Resources | undefined>(() => {
    try {
      return teamLink(location.hash);
    } catch {
      return undefined;
    }
  });
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState('');
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [results, add] = useState<Result[]>([]);
  const [link, setLink] = useState<Link>();
  const [email, enter] = useState('');
  const [url, share] = useState('');
  const [need, pick] = useState<Resource>();
  const [files, remember] = useState(readLeftover);
  const report = (name: string, ok: boolean, note?: string) =>
    add((all) => [...all, {name, ok, note}]);
  function keep(next: Leftover[]) {
    remember(next);
    if (next.length) localStorage.setItem(leftover, JSON.stringify(next));
    else localStorage.removeItem(leftover);
  }
  useEffect(() => {
    if (configured)
      loadGoogle()
        .then(() => setReady(true))
        .catch(() => fail('Could not load Google. Check your connection.'));
  }, []);
  function run(action: () => Promise<void>) {
    wait(true);
    fail('');
    action()
      .catch((e) =>
        fail(e instanceof Error && e.message ? e.message : 'Failed'),
      )
      .finally(() => wait(false));
  }
  async function start() {
    const access = token || (await signIn(client));
    setToken(access);
    const account = await accountOf(access);
    if (!invited) {
      setLink(
        await tryAlone(access, sample(), report, ({id, folder}) =>
          keep([...files, {id, account}, {id: folder, account}]),
        ),
      );
      return;
    }
    if (need === 'id') await selectShared(access, [invited.id, invited.folder]);
    else if (need) await selectResource(access, invited.folder, true);
    for (const key of ['id', 'folder'] as const)
      try {
        await inspectResource(access, invited[key], key, invited.place);
      } catch (e) {
        if (!(e instanceof Error) || !['403', '404'].includes(e.message))
          throw e;
        if (!pickerEnabled) {
          report('The coworker can open the shared files', false, e.message);
          fail(
            'Google Picker is not configured. New employees may be unable to open this inventory.',
          );
          return;
        }
        pick(key);
        return;
      }
    report(
      'The coworker can open the shared files',
      true,
      need === 'folder' ? '2×' : need ? '1×' : '',
    );
    pick(undefined);
    const photo = await tryAsGuest(access, invited, sample(), report);
    if (photo) keep([...files, {id: photo, account}]);
  }
  async function meet() {
    await invite(token, link!, email);
    const address = new URL(inviteUrl(link!, lang));
    address.search = 'drivetest';
    share(address.href);
    await tryTogether(token, link!, sample(), report);
  }
  async function clean() {
    const access = token || (await signIn(client));
    const account = await accountOf(access);
    const own = files.filter((x) => x.account === account);
    if (!own.length)
      throw Error('Log in with the Google account that ran the test.');
    setToken(access);
    for (const {id} of own) await erase(access, id);
    keep(files.filter((x) => x.account !== account));
    setLink(undefined);
    share('');
  }
  if (!configured)
    return <p role="alert">{t('Google sign-in is unavailable here.')}</p>;
  const done = !busy && results.length > 0 && !need;
  return (
    <div className="equipment">
      <h1>{t('Google Drive test')}</h1>
      <p>
        {t(
          'This page checks shared inventories in Google Drive with made-up items. It does not touch your own inventories.',
        )}
      </p>
      {!done && !link && (
        <button
          className="primary"
          disabled={!ready || busy}
          onClick={() => run(start)}
        >
          {t(
            need === 'folder'
              ? 'Select photo folder'
              : need
                ? 'Select the shared files'
                : 'Log in and start the test',
          )}
        </button>
      )}
      <ul>
        {results.map((x, i) => (
          <li key={i}>
            <b className={x.ok ? '' : 'danger'}>
              {x.ok ? '✓' : '✗'} {t(x.ok ? 'Passed' : 'Failed')}
            </b>{' '}
            · {t(x.name)}
            {x.note && ' · ' + x.note}
          </li>
        ))}
      </ul>
      {link && !url && !busy && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(meet);
          }}
        >
          <h2>{t('Test with a second Google account')}</h2>
          <label>
            {t('Email of your second Google account')}
            <input
              type="email"
              autoComplete="off"
              required
              value={email}
              onChange={(e) => enter(e.target.value)}
            />
          </label>
          <button className="primary">{t('Share the test inventory')}</button>
          <small>
            {t(
              'This gives that account access to the test files only. Google sends no email.',
            )}
          </small>
        </form>
      )}
      {url && (
        <>
          <p>
            {t(
              'Open this link in a private window or on another device, and log in with the second account. Keep this page open.',
            )}
          </p>
          <label>
            {t('Test link')}
            <input readOnly value={url} onFocus={(e) => e.target.select()} />
          </label>
          <button
            onClick={() => {
              navigator.clipboard.writeText(url).catch(() => {});
            }}
          >
            {t('Copy link')}
          </button>
        </>
      )}
      {busy && <p role="status">{t('Working…')}</p>}
      {error && <p role="alert">{t(error)}</p>}
      {!!files.length && !busy && (
        <>
          <button disabled={!ready} onClick={() => run(clean)}>
            {t('Delete the test files')}
          </button>
          {invited && (
            <small>
              {t(
                'Wait until the first page shows all results before deleting.',
              )}
            </small>
          )}
        </>
      )}
    </div>
  );
}
