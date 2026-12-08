/**
 * assets/js/ui.js — shared UI helpers. (M2)
 *   UI.showToast(text)       accessible success toast (role="status")
 *   UI.showError(text)       error modal (role="alertdialog")
 *   UI.buildCard(s, opts)    one suggestion card, built with textContent only
 *   UI.setStatusBadge(b, st) show open / planned / done on a badge
 *
 * User text is ALWAYS inserted with textContent, never innerHTML (XSS safe).
 */
(function () {
  'use strict';

  const CATEGORY_LABELS = {
    lecture: 'Lecture Feedback',
    lab: 'Lab Equipment',
    revision: 'Revision Request',
  };
  const CATEGORY_BADGES = {
    lecture: 'text-bg-primary',
    lab: 'text-bg-warning',
    revision: 'text-bg-success',
  };
  const STATUS_LABELS = { open: 'Open', planned: 'Planned', done: 'Done' };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function formatDate(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  const STATUS_BADGES = { open: 'text-bg-light border', planned: 'text-bg-info', done: 'text-bg-dark' };

  /** Show a status (open / planned / done) on a badge element. */
  function setStatusBadge(badge, status) {
    badge.className = 'badge status-badge ' + (STATUS_BADGES[status] || 'text-bg-light border');
    badge.textContent = STATUS_LABELS[status] || status;
  }

  function showToast(text) {
    const toastEl = document.getElementById('app-toast');
    if (!toastEl) return;
    toastEl.querySelector('.toast-body').textContent = text;
    bootstrap.Toast.getOrCreateInstance(toastEl, { delay: 3500 }).show();
  }

  function showError(text) {
    const modalEl = document.getElementById('error-modal');
    if (!modalEl) {
      alert(text);
      return;
    }
    modalEl.querySelector('.error-modal-text').textContent = text;
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }

  /**
   * Build one card inside a responsive grid column.
   * opts.withVote (default true) adds the +1 button.
   */
  function buildCard(s, opts = {}) {
    const withVote = opts.withVote !== false;

    const col = el('div', 'col-12 col-md-6 col-lg-4');
    const card = el('article', 'card h-100 shadow-sm suggestion-card');
    card.dataset.id = s.id;

    const body = el('div', 'card-body d-flex flex-column');

    // Badges row: category + optional module code + status
    const badges = el('div', 'd-flex flex-wrap gap-2 mb-3');
    badges.append(
      el('span', 'badge ' + (CATEGORY_BADGES[s.category] || 'text-bg-secondary'),
        CATEGORY_LABELS[s.category] || s.category)
    );
    if (s.module_code) {
      badges.append(el('span', 'badge text-bg-light border', s.module_code));
    }
    // Status badge on every card (staff can change it in Staff view)
    const statusBadge = el('span', 'badge status-badge');
    statusBadge.dataset.statusBadge = '';
    setStatusBadge(statusBadge, s.status || 'open');
    badges.append(statusBadge);

    const message = el('p', 'card-text flex-grow-1 suggestion-message', s.message);

    // Footer: date + vote count + button
    const footer = el('div', 'd-flex align-items-center justify-content-between gap-2 mt-2');
    const date = el('time', 'text-body-secondary small', formatDate(s.created_at));
    date.dateTime = s.created_at;

    const voteGroup = el('div', 'd-flex align-items-center gap-2');
    const count = el('span', 'badge rounded-pill text-bg-secondary fs-6', String(s.upvotes));
    count.dataset.upvoteCount = '';
    voteGroup.append(count, el('span', 'visually-hidden', 'upvotes'));

    if (withVote) {
      const btn = el('button', 'btn btn-outline-primary btn-sm upvote-btn');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', 'Upvote this suggestion');
      btn.append(el('span', null, '+1 '), el('span', 'upvote-label', 'Upvote'));
      voteGroup.append(btn);
    }

    footer.append(date, voteGroup);
    body.append(badges, message, footer);
    card.append(body);
    col.append(card);
    return col;
  }

  window.UI = { showToast, showError, buildCard, setStatusBadge, CATEGORY_LABELS, STATUS_LABELS };
})();
