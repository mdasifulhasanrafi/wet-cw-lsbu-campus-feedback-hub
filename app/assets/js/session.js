/**
 * assets/js/session.js — who is signed in, on every page. (M1)
 *   Session.ready  → a promise of { loggedIn, role, roleLabel, name, email, classMember, canTakePart }
 *                    (role: staff | lecturer | rep | null). The same object is updated
 *                    when someone enters the class code (join.js).
 * Also changes the navbar's "Sign in" link to show the signed-in role, and adds a
 * "Sign out" button next to it on every page.
 * The sign-in itself is an HttpOnly cookie that JavaScript can't read, so we ask the server.
 */
(function () {
  'use strict';

  const SIGNED_OUT = { loggedIn: false, role: null, roleLabel: null, name: null, email: null, classMember: false, canTakePart: false };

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
      link.textContent = info.name || info.roleLabel;
      const tick = document.createElement('span');
      tick.className = 'nav-verified';
      tick.textContent = ' ✓';
      tick.setAttribute('aria-hidden', 'true');
      link.append(tick, Object.assign(document.createElement('span'), { className: 'visually-hidden', textContent: ' (signed in)' }));

      // "Sign out" next to it (the staff page has its own sign-out buttons)
      const item = link.closest('li');
      if (!item || document.getElementById('login-form')) return;
      const li = document.createElement('li');
      li.className = 'nav-item';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'nav-link btn btn-link';
      button.textContent = 'Sign out';
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await fetch('api/admin.php?action=logout', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
          });
        } catch (e) {
          /* the cookie runs out anyway */
        }
        location.reload();   // show the page as a signed-out visitor
      });
      li.append(button);
      item.after(li);
    });
  });

  window.Session = { ready };
})();
