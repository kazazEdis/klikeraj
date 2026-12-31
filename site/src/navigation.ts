import {useEffect, useState} from 'react';
import {canLeave, stay} from './unsaved';

function isTracker() {
  return (
    location.pathname.endsWith('/inventory-tracker/') ||
    (location.pathname.endsWith('/ledgers/') &&
      new URLSearchParams(location.search).get('type') === 'inventory') ||
    location.hash === '#equipment'
  );
}

function currentRoute() {
  if (isTracker()) return 'inventory';
  return location.pathname.endsWith('/ledgers/') ? 'ledgers' : 'counters';
}

// The open ledger lives in the history entry. Its ID never reaches the host.
function currentLedger(): string {
  const id = history.state?.ledger;
  return typeof id === 'string' ? id : '';
}

// Invitations, QR links and shared views keep their independent startup paths.
export function useNavigation() {
  const [route, setRoute] = useState(currentRoute);
  const [ledger, setLedger] = useState(currentLedger);
  const equipment = route === 'inventory';
  const loans = route === 'ledgers';
  function navigate(path: string) {
    if (!canLeave()) return;
    if (location.hash) {
      location.assign(path);
      return;
    }
    history.pushState(null, '', path);
    setRoute(currentRoute());
    setLedger('');
    window.scrollTo(0, 0);
  }
  function openLedger(id: string) {
    history.pushState({ledger: id}, '', location.href);
    setLedger(id);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    function restore() {
      if (!canLeave()) {
        stay();
        return;
      }
      setLedger(currentLedger());
      setRoute(currentRoute());
    }
    function follow(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        location.hash
      )
        return;
      const link =
        event.target instanceof Element ? event.target.closest('a') : null;
      if (!link || link.target || link.hasAttribute('download')) return;
      const path = link.getAttribute('href');
      if (!path || !/^\/(hr\/)?((inventory-tracker|ledgers)\/)?$/.test(path))
        return;
      event.preventDefault();
      if (path !== location.pathname + location.search) navigate(path);
    }
    window.addEventListener('popstate', restore);
    document.addEventListener('click', follow);
    return () => {
      window.removeEventListener('popstate', restore);
      document.removeEventListener('click', follow);
    };
  }, []);
  return {equipment, loans, navigate, ledger, openLedger};
}
