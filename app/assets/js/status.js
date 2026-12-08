/**
 * assets/js/status.js — Staff view: change a suggestion's status. (M1)
 * Turning on "Staff view" shows Open / Planned / Done buttons on each card.
 * A click saves the new status with fetch() and updates the badge without a reload.
 * This is a demo: there is no login, so anyone can switch Staff view on.
 */
(function () {
  'use strict';

  const KEY = 'feedbackbox.staffView';
  const toggle = document.getElementById('staff-toggle');

  function isStaffView() {
    return document.body.classList.contains('staff-view');
  }

  function setStaffView(on) {
    document.body.classList.toggle('staff-view', on);
    if (toggle) toggle.checked = on;
    try {
      localStorage.setItem(KEY, on ? '1' : '0');
    } catch (e) {
      /* storage blocked: fine, it just won't be remembered */
    }
  }

  // Remember the switch between visits
  let saved = false;
  try {
    saved = localStorage.getItem(KEY) === '1';
  } catch (e) {
    saved = false;
  }
  setStaffView(saved);

  if (toggle) {
    toggle.addEventListener('change', () => {
      setStaffView(toggle.checked);
      UI.showToast(toggle.checked ? 'Staff view on: you can now change each suggestion\'s status.' : 'Staff view off.');
    });
  }

  /** Add the three status buttons to one card. Called by wishlist.js for every card. */
  function attach(col, suggestion) {
    const body = col.querySelector('.card-body');
    const badge = col.querySelector('[data-status-badge]');

    const group = document.createElement('div');
    group.className = 'staff-controls btn-group btn-group-sm mt-3';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Set status');

    let current = suggestion.status || 'open';

    ['open', 'planned', 'done'].forEach((status) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-outline-secondary';
      btn.textContent = UI.STATUS_LABELS[status];
      btn.dataset.status = status;
      btn.setAttribute('aria-pressed', String(status === current));
      btn.classList.toggle('active', status === current);

      btn.addEventListener('click', async () => {
        if (status === current || !isStaffView()) return;
        group.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        try {
          const result = await Api.setStatus(suggestion.id, status);
          current = result.status;
          suggestion.status = result.status;
          UI.setStatusBadge(badge, result.status);      // update the DOM, no reload
          group.querySelectorAll('button').forEach((b) => {
            const on = b.dataset.status === current;
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', String(on));
          });
          UI.showToast('Status changed to ' + UI.STATUS_LABELS[result.status] + '.');
        } catch (err) {
          UI.showError(err.message);
        } finally {
          group.querySelectorAll('button').forEach((b) => { b.disabled = false; });
        }
      });

      group.append(btn);
    });

    body.append(group);
  }

  window.Status = { attach, isStaffView };
})();
