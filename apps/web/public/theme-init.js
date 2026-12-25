// Runs before the page is drawn. Applies the saved theme, or the system one.
// It is a separate file (not inline) so a strict Content-Security-Policy can
// be added later without an exception for inline scripts.
(function () {
  try {
    var saved = localStorage.getItem('reprolab-theme');
    var dark =
      saved === 'dark' ||
      (saved !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    // The browser's own bar takes the colour of the site's top bar.
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#160e14' : '#f8f5f7');
  } catch {
    // Storage can be blocked. The page then follows the system setting.
  }
})();
