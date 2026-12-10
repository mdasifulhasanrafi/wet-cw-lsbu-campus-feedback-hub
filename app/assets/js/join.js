/**
 * assets/js/join.js — the class code. (M3)
 * Anyone can read the Wishlist, but posting, voting, commenting and reporting
 * need the class code (shared in class and on Moodle) or a sign-in.
 *
 *   await Join.ensure()   → true if this visitor may take part (asks for the code if needed)
 *   Join.handle(err)      → true if err was "class code needed" (and the code was asked for)
 */
(function () {
  'use strict';

  const modalEl = document.getElementById('join-modal');
  const banner = document.getElementById('join-banner');
  if (!modalEl) {
    window.Join = { ensure: async () => true, handle: () => false };
    return;
  }

  const form = document.getElementById('join-form');
  const input = document.getElementById('class-code');
  const error = document.getElementById('class-code-error');
  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  let waiting = null;   // resolve() of the current ensure() call

  function setError(text) {
    error.textContent = text;
    input.classList.toggle('is-invalid', Boolean(text));
    if (text) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  function finish(ok) {
    if (waiting) {
      const resolve = waiting;
      waiting = null;
      resolve(ok);
    }
  }

  modalEl.addEventListener('shown.bs.modal', () => input.focus());
  modalEl.addEventListener('hidden.bs.modal', () => finish(false));
  input.addEventListener('input', () => setError(''));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = input.value.trim();
    if (!code) {
      setError('Please enter the class code.');
      input.focus();
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const response = await fetch('api/admin.php?action=join', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Requested-With': 'fetch' },
        body: JSON.stringify({ code }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || !body.ok) {
        const text = body && body.error ? new DOMParser().parseFromString(body.error, 'text/html').documentElement.textContent : 'Could not check the code.';
        setError(text);
        input.select();
        return;
      }
      const info = await Session.ready;
      info.classMember = true;
      info.canTakePart = true;
      if (banner) banner.hidden = true;
      form.reset();
      const resolve = waiting;
      waiting = null;
      modal.hide();
      UI.showToast('Thanks! You can now post, vote and comment.');
      if (resolve) resolve(true);
    } catch (e) {
      setError('Cannot reach the server. Check your connection and try again.');
    } finally {
      button.disabled = false;
    }
  });

  function ask() {
    finish(false);
    setError('');
    return new Promise((resolve) => {
      waiting = resolve;
      modal.show();
    });
  }

  async function ensure() {
    const info = await Session.ready;
    if (info.canTakePart) return true;
    return ask();
  }

  // The class cookie can run out: if the server says the code is needed, ask again.
  function handle(err) {
    if (!err || err.code !== 'class_code') return false;
    Session.ready.then((info) => { info.classMember = false; info.canTakePart = false; });
    ask();
    return true;
  }

  Session.ready.then((info) => {
    if (banner) banner.hidden = info.canTakePart;
  });
  if (banner) banner.querySelector('button').addEventListener('click', () => ask());

  window.Join = { ensure, handle };
})();
