import {useEffect, useState} from 'react';

// Keep authorization in this document only. Changing screens must neither
// discard the session nor extend its lifetime.
export function useOwnerSession() {
  const [token, setToken] = useState('');
  const [sessionMessage, explain] = useState(() => {
    const nav = performance.getEntriesByType?.('navigation')[0] as
      PerformanceNavigationTiming | undefined;
    return nav?.type === 'reload'
      ? 'The page reloaded. Reconnect to your saved spreadsheet.'
      : '';
  });
  function updateToken(value: string) {
    setToken(value);
    explain('');
  }
  function expire() {
    setToken('');
    explain('Google session expired. Sign in again.');
  }
  useEffect(() => {
    if (!token) return;
    const timer = setTimeout(expire, 55 * 60000);
    return () => clearTimeout(timer);
  }, [token]);
  return {token, updateToken, expire, sessionMessage};
}

export type OwnerSession = ReturnType<typeof useOwnerSession>;
