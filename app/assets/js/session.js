/**
 * assets/js/session.js — who is signed in, on every page. (M1)
 *   Session.ready  → a promise of { loggedIn, role, roleLabel, classMember, canTakePart }
 *                    (role: staff | lecturer | rep | null). The same object is updated
 *                    when someone enters the class code (join.js).
 * Also changes the navbar's "Sign in" link to show the signed-in role.
 * The sign-in itself is an HttpOnly cookie that JavaScript can't read, so we ask the server.
 */
(function () {
  'use strict';

  const SIGNED_OUT = { loggedIn: false, role: null, roleLabel: null, classMember: false, canTakePart: false };

  const ready = fetch('api/admin.php?action=session', {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  })
    .then((response) => response.json())
    .then((body) => (body && body.ok && body.data ? body.data : { ...SIGNED_OUT }))
    .catch(() => ({ ...SIGNED_OUT }));

  ready.then((info) => {
    if (!info.loggedIn) return;
    document.querySelectorAll('[data-signin-link]').forEach((link) => {
      link.textContent = info.roleLabel;
      const tick = document.createElement('span');
      tick.className = 'nav-verified';
      tick.textContent = ' ✓';
      tick.setAttribute('aria-hidden', 'true');
      link.append(tick, Object.assign(document.createElement('span'), { className: 'visually-hidden', textContent: ' (signed in)' }));
    });
  });

  window.Session = { ready };
})();
