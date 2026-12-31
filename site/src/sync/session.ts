import {useSyncExternalStore} from 'react';
import {client, configured, identity, loadGoogle, signIn} from '../google';
import {currentLogin, logIn, logOut, setOwner, watchLogin} from '../login';
import {onSave} from '../records';
import {bookKey} from '../loans/backup';
import {catalogKey} from '../loans/ledger';
import {editing} from '../unsaved';
import type {KnownInventory} from './inventories';
import {connect} from './drive';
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
  inventories: Record<string, KnownInventory>;
  // A backup restored on another device replaced an inventory here.
  replaced: boolean;
}
let session: Session = {
  account: '',
  clashes: {},
  ready: false,
  signedIn: false,
  busy: false,
  error: '',
  unreadable: [],
  inventories: {},
  replaced: false,
};
const watchers = new Set<() => void>();
function update(patch: Partial<Session>) {
  session = {...session, ...patch};
  watchers.forEach((notify) => notify());
}
// The shared login's token, while that login is the account of these ledgers.
let token = '';
let timer: ReturnType<typeof setTimeout> | undefined;
let again = false;

async function reload() {
  const state = await readState();
  update({
    account: state?.account ?? '',
    synced: state?.synced,
    folder: state?.folder,
    clashes: state?.clashes ?? {},
    inventories: state?.inventories ?? {},
  });
  if (currentLogin().owner !== session.account) setOwner(session.account);
  follow();
}
// The inventory can start or end the login too.
function follow() {
  const login = currentLogin();
  if (!login.token) {
    if (!token) return;
    token = '';
    update({signedIn: false, error: login.message});
  } else if (login.token !== token && login.account === session.account) {
    token = login.token;
    update({signedIn: true, error: ''});
    schedule(0);
  }
}
let started = false;
function start() {
  if (started) return;
  started = true;
  watchLogin(follow);
  void reload()
    .then(() => {
      if (session.account && configured) void prepare();
    })
    .catch(() => {});
  onSave((key) => {
    if (key === stateKey) void reload().catch(() => {});
    else if (
      key === catalogKey ||
      key.startsWith(bookKey('')) ||
      key.startsWith('klikeraj-equipment')
    )
      schedule(2000);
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
export async function begin() {
  update({busy: true, error: ''});
  try {
    const known = session.account;
    // The inventory may already be logged in. One login serves both.
    const access =
      (!known && currentLogin().token) ||
      (await signIn(client, !!known, known || undefined));
    const account = await identity(access).catch((error) => {
      if (access === currentLogin().token) logOut();
      throw error;
    });
    if (known && known !== account) {
      update({
        error:
          'This browser syncs with another Google account. Sign in with that account or log out first.',
      });
      return;
    }
    token = access;
    logIn(access, account);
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
  logOut();
  clearTimeout(timer);
  await exclusive(async () => {
    const state = await readState();
    if (clear && state)
      await (await import('./inventories')).clearInventories(state);
    await forget(clear);
  });
  await reload();
}
// Everything from the other devices is here once this ends.
export async function syncNow() {
  if (!session.account) return;
  const start = new Date().toISOString();
  for (let i = 0; running && i < 300; i++)
    await new Promise((resolve) => setTimeout(resolve, 200));
  await run(session.account);
  // Another tab may hold the sync, or it may have failed.
  const state = await readState();
  if (
    session.error ||
    session.unreadable.length ||
    !state?.synced ||
    state.synced < start
  )
    throw Error('Not synced');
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
          const drive = connect(access);
          let index: ReturnType<typeof drive.list> | undefined;
          // Both read the same list of files.
          const once = {...drive, list: () => (index ??= drive.list())};
          const ledgers = await syncLedgers(once, account);
          const {syncInventories} = await import('./inventories');
          const items = await syncInventories(once);
          update({
            unreadable: [...ledgers.unreadable, ...items.unreadable],
            replaced: session.replaced || items.replaced,
            error: '',
          });
          return;
        } catch (error) {
          // Another device was faster. Merge its upload first.
          if (
            attempt > 3 ||
            !(error instanceof Error && error.message === 'Changed')
          )
            throw error;
          // Two devices that wait equally long would collide again.
          await new Promise((resolve) =>
            setTimeout(resolve, 200 + Math.random() * 800 * (attempt + 1)),
          );
        }
      }
    }, true);
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    if (access !== token) return;
    if (reason === '401') logOut('Google session expired. Sign in again.');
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
