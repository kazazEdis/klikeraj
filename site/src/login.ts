import {useSyncExternalStore} from 'react';

// The one Google login that ledgers and the inventory share. It stays in
// memory only. Google issues a token for about an hour.
export interface Login {
  token: string;
  account: string;
  // Why the last login ended.
  message: string;
  // The account the ledgers sync with. Undefined until it has been read.
  owner?: string;
  // The open inventory is linked to a sheet but cannot sync now.
  paused: boolean;
}
const expired = 'Google session expired. Sign in again.';
let login: Login = {token: '', account: '', message: '', paused: false};
let expiry: ReturnType<typeof setTimeout> | undefined;
const watchers = new Set<() => void>();
function update(patch: Partial<Login>) {
  login = {...login, ...patch};
  watchers.forEach((notify) => notify());
}
export const currentLogin = () => login;
export function watchLogin(notify: () => void) {
  watchers.add(notify);
  return () => {
    watchers.delete(notify);
  };
}
export const useLogin = () => useSyncExternalStore(watchLogin, currentLogin);
export function logIn(token: string, account: string) {
  clearTimeout(expiry);
  expiry = setTimeout(() => logOut(expired), 55 * 60000);
  update({token, account, message: ''});
}
export function logOut(message = '') {
  clearTimeout(expiry);
  update({token: '', account: '', message});
}
export const setOwner = (owner: string) => update({owner});
export function pauseInventory(paused: boolean) {
  if (paused !== login.paused) update({paused});
}
// A login started in the inventory also serves the ledgers, unless they
// already sync with another account.
export function share(token: string, account: string) {
  const {owner} = login;
  if (owner === undefined || (owner && owner !== account)) return false;
  if (login.token && login.account !== account) return false;
  logIn(token, account);
  return true;
}
