// Use the same appearance on static pages as on the counter board.
try {
  const theme = JSON.parse(
    localStorage.getItem('klikeraj-v1') ?? 'null',
  )?.theme;
  if (theme === 'Dark' || theme === 'Light') {
    document.documentElement.dataset.theme = theme;
  }
} catch {
  // Follow the system preference when local storage is unavailable.
}
