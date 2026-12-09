/**
 * assets/js/frame-guard.js — stops other websites showing this site inside a frame
 * (clickjacking: tricking someone into clicking a hidden button, e.g. "Delete" on the
 * staff dashboard). Plain .html pages can't send the X-Frame-Options header, so this
 * script does the job instead: if the page is framed, it hides itself and tries to
 * break out to the real site.
 */
(function () {
  'use strict';
  if (window.top === window.self) return;            // not in a frame: nothing to do
  document.documentElement.style.display = 'none';   // never show a framed copy
  try {
    window.top.location = window.self.location.href; // break out to the real page
  } catch (e) {
    /* a sandboxed frame may block this; the page stays hidden either way */
  }
})();
