const flag = 'klikeraj-drive';
// Until it covers counters and has been tried with real accounts, only an
// address with ?drive offers the login. A browser that used it keeps it.
export const driveOffered = (() => {
  try {
    return (
      new URLSearchParams(location.search).has('drive') ||
      localStorage.getItem(flag) !== null
    );
  } catch {
    return false;
  }
})();
export function rememberDrive(connected: boolean) {
  try {
    if (connected) localStorage.setItem(flag, '1');
    else localStorage.removeItem(flag);
  } catch {
    // The login can still be opened with ?drive.
  }
}
