import {useEffect, useState} from 'react';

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

// Invitations, QR links and shared views keep their independent startup paths.
export function useNavigation() {
  const [route, setRoute] = useState(currentRoute);
  const equipment = route === 'inventory';
  const loans = route === 'ledgers';
  function navigate(path: string) {
    if (location.hash) {
      location.assign(path);
      return;
    }
    history.pushState(null, '', path);
    setRoute(currentRoute());
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    function restore() {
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
  return {equipment, loans, navigate};
}
