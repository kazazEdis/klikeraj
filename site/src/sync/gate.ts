const flag = 'klikeraj-drive';
// Until the login covers counters and has been tried with real accounts, only
// an address with ?drive offers it. The browser then keeps the button.
export const driveLink = new URLSearchParams(location.search).has('drive');
export const driveOffered = (() => {
  try {
    if (driveLink) localStorage.setItem(flag, '1');
    return driveLink || localStorage.getItem(flag) !== null;
  } catch {
    return driveLink;
  }
})();
