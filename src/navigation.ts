import {useEffect, useState} from 'react';

function isTracker() {
  return (
    location.pathname.endsWith('/inventory-tracker/') ||
    location.hash === '#equipment'
  );
}

// Only the counters and personal tracker share a document. Invitations,
// QR links and shared views must keep their independent startup paths.
export function useNavigation() {
  const [equipment, setEquipment] = useState(isTracker);
  const [loans, setLoans] = useState(() =>
    location.pathname.endsWith('/ledgers/'),
  );
  function navigate(path: string) {
    if (location.hash) {
      location.assign(path);
      return;
    }
    history.pushState(null, '', path);
    setEquipment(isTracker());
    setLoans(location.pathname.endsWith('/ledgers/'));
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    function restore() {
      setEquipment(isTracker());
      setLoans(location.pathname.endsWith('/ledgers/'));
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
      if (path !== location.pathname) navigate(path);
    }
    window.addEventListener('popstate', restore);
    document.addEventListener('click', follow);
    return () => {
      window.removeEventListener('popstate', restore);
      document.removeEventListener('click', follow);
    };
  }, []);
  return {equipment, loans, navigate};
}
