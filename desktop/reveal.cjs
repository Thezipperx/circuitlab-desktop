'use strict';
/** Shows a window once it has something to show. Electron announces that, but on Wayland the announcement may never come
 * (https://github.com/electron/electron/issues/48859), and the program would stay out of sight as if it had not opened.
 * Call what this returns when the page has loaded: if there is no word after `grace` milliseconds, it is shown anyway.
 * `show` runs once, with true when Electron did announce it. */
function revealWhenReady(window, show, grace) {
  let timer = null, done = false;
  const reveal = announced => { if (done) return; done = true; clearTimeout(timer); if (!window.isDestroyed()) show(announced); };
  window.once('ready-to-show', () => reveal(true));
  return () => { if (!done) timer = setTimeout(() => reveal(false), grace); };
}

module.exports = { revealWhenReady };
