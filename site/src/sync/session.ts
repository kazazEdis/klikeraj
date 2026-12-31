import {useSyncExternalStore} from 'react';
import {client, configured, identity, loadGoogle, signIn} from '../google';
import {onSave} from '../records';
import {bookKey} from '../loans/backup';
import {catalogKey} from '../loans/ledger';
import {editing} from '../unsaved';
import {connect} from './drive';
import {rememberDrive} from './gate';
import {
  forget,
  readState,
  stateKey,
  syncLedgers,
  type SyncState,
} from './ledgers';

// One session for the whole page, so that changing screens keeps it.
export interface Session {
  // Empty until this browser has been connected.
  account: string;
  synced?: string;
  folder?: string;
  clashes: SyncState['clashes'];
  ready: boolean;
  signedIn: boolean;
  busy: boolean;
  error: string;
  unreadable: string[];
}
let session: Session = {
  account: '',
  clashes: {},
  ready: false,
  signedIn: false,
  busy: false,
  error: '',
  unreadable: [],
};
const watchers = new Set<() => void>();
function update(patch: Partial<Session>) {
  session = {...session, ...patch};
  watchers.forEach((notify) => notify());
}
// The token stays in memory. Google issues it for about an hour.
let token = '';
let expiry: ReturnType<typeof setTimeout> | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let again = false;

async function reload() {
  const state = await readState();
  rememberDrive(!!state);
  update({
    account: state?.account ?? '',
    synced: state?.synced,
    folder: state?.folder,
    clashes: state?.clashes ?? {},
  });
}
let started = false;
function start() {
  if (started) return;
  started = true;
  void reload()
    .then(() => {
      if (session.account && configured) void prepare();
    })
    .catch(() => {});
  onSave((key) => {
    if (key === stateKey) void reload().catch(() => {});
    else if (key === catalogKey || key.startsWith(bookKey(''))) schedule(2000);
  });
  addEventListener('online', () => schedule(0));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) schedule(0);
  });
  setInterval(() => {
    if (!document.hidden) schedule(0);
  }, 60000);
}
export function useDrive() {
  return useSyncExternalStore(
    (notify) => {
      start();
      watchers.add(notify);
      return () => {
        watchers.delete(notify);
      };
    },
    () => session,
  );
}

// Load Google before the click. Browsers block a sign-in window opened later.
export async function prepare() {
  try {
    await loadGoogle();
    update({ready: true, error: ''});
  } catch {
    update({error: 'Could not load Google. Check your connection.'});
  }
}
function end(error = '') {
  token = '';
  clearTimeout(expiry);
  update({signedIn: false, error});
}
export async function begin() {
  update({busy: true, error: ''});
  try {
    const known = session.account;
    const access = await signIn(client, !!known, known || undefined);
    const account = await identity(access);
    if (known && known !== account) {
      update({
        error:
          'This browser syncs with another Google account. Sign in with that account or log out first.',
      });
      return;
    }
    token = access;
    clearTimeout(expiry);
    expiry = setTimeout(() => end(), 55 * 60000);
    update({signedIn: true});
    // The first sync also records the account.
    await run(account);
  } catch {
    if (!token)
      update({
        error: 'Sign-in failed or cancelled. Allow pop-ups and try again.',
      });
  } finally {
    update({busy: false});
  }
}
// The files in Drive always stay as they are.
export async function disconnect(clear: boolean) {
  end();
  clearTimeout(timer);
  await exclusive(() => forget(clear));
  await reload();
}
export function schedule(delay: number) {
  if (!token) return;
  clearTimeout(timer);
  timer = setTimeout(() => void run(session.account), delay);
}
// Only one tab may sync at a time.
async function exclusive(work: () => Promise<void>, skip = false) {
  if (!navigator.locks) return work();
  await navigator.locks.request(
    'klikeraj-drive-sync',
    {ifAvailable: skip},
    async (lock) => {
      if (lock) await work();
    },
  );
}
let running = false;
async function run(account: string) {
  // An open form keeps its place. The next check follows within a minute.
  if (!token || !account || !navigator.onLine || editing()) return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  update({busy: true});
  const access = token;
  try {
    await exclusive(async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          const {unreadable} = await syncLedgers(connect(access), account);
          update({unreadable, error: ''});
          return;
        } catch (error) {
          // Another device was faster. Merge its upload first.
          if (
            attempt > 3 ||
            !(error instanceof Error && error.message === 'Changed')
          )
            throw error;
        }
      }
    }, true);
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    if (access !== token) return;
    if (reason === '401') end('Google session expired. Sign in again.');
    else
      update({
        error:
          'Drive sync paused. Your changes are saved in this browser and will be sent later.',
      });
  } finally {
    running = false;
    update({busy: false});
    if (again) {
      again = false;
      schedule(500);
    }
  }
}
