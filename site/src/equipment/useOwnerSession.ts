import {useEffect, useRef, useState} from 'react';
import {currentLogin, logOut, share, useLogin} from '../login';
import {driveOffered} from '../sync/gate';

// Keep authorization in this document only. Changing screens must neither
// discard the session nor extend its lifetime.
export function useOwnerSession() {
  const login = useLogin();
  // A separate session, for a sheet that belongs to another account.
  const [own, setOwn] = useState('');
  const latest = useRef('');
  // The shared login that cannot open this sheet.
  const [refused, setRefused] = useState('');
  const token = own || (login.token === refused ? '' : login.token);
  const [message, explain] = useState(() => {
    const nav = performance.getEntriesByType?.('navigation')[0] as
      PerformanceNavigationTiming | undefined;
    return nav?.type === 'reload'
      ? 'The page reloaded. Reconnect to your saved spreadsheet.'
      : '';
  });
  function keep(value: string) {
    latest.current = value;
    setOwn(value);
  }
  function end(reason = '') {
    if (own && own !== login.token) {
      keep('');
      // The shared login belongs to the ledgers and stays.
      setRefused(login.token);
    } else {
      keep('');
      logOut(reason);
    }
    explain(reason);
  }
  function updateToken(value: string) {
    if (!value) {
      end();
      return;
    }
    explain('');
    if (!driveOffered) {
      keep(value);
      return;
    }
    latest.current = value;
    void import('../google')
      .then(({identity}) => identity(value))
      .then((account) => share(value, account))
      .catch(() => false)
      .then((shared) => {
        // The session may have ended or changed meanwhile.
        if (latest.current === value) keep(shared ? '' : value);
      });
  }
  function expire() {
    end('Google session expired. Sign in again.');
  }
  // Returns false when the session is not the shared one.
  function refuse(
    reason = 'Your Google login cannot open this sheet. Log in with the account that owns it.',
  ) {
    if (own || !login.token) return false;
    setRefused(login.token);
    explain(reason);
    return true;
  }
  useEffect(() => {
    if (!own) return;
    const timer = setTimeout(expire, 55 * 60000);
    return () => clearTimeout(timer);
  }, [own]);
  const wrongAccount = !token && !!login.token;
  return {
    token,
    updateToken,
    expire,
    refuse,
    sessionMessage: message || login.message,
    // Continue with the account already in use, unless it cannot open the sheet.
    hint: () => ({
      resume: !wrongAccount,
      account: (!wrongAccount && currentLogin().owner) || undefined,
    }),
  };
}

export type OwnerSession = ReturnType<typeof useOwnerSession>;
