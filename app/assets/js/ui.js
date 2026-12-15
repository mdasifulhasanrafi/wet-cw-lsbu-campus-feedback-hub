/**
 * assets/js/ui.js — shared UI helpers. (M2)
 *   UI.showToast(text)       accessible success toast (role="status")
 *   UI.showError(text)       error modal (role="alertdialog")
 *   UI.buildCard(s, opts)    one suggestion card, built with textContent only
 *   UI.setStatusBadge(b, st) show pending / open / planned / done on a badge
 *   UI.authorBadge(role, name) "Anonymous student", or a name and a verified "✓ Course Rep" badge
 *   UI.formatDate(iso)
 *
 * User text is ALWAYS inserted with textContent, never innerHTML (XSS safe).
 */
(function () {
  'use strict';

  // Keep these lists in step with lib/categories.php
  const CATEGORY_LABELS = {
    lecture: 'Lecture Feedback',
    lab: 'Lab Equipment',
    revision: 'Revision Request',
    assessment: 'Assessment & Deadlines',
    online: 'Moodle & Online Learning',
    timetable: 'Timetable & Rooms',
    support: 'Support & Wellbeing',
    general: 'General / Other',
  };

  // Who a suggestion is for
  const AUDIENCE_LABELS = {
    module: 'Module team',
    course: 'Course leader & team',
    it: 'Lab & IT support',
    library: 'Library',
    support: 'Student support',
    estates: 'Timetabling & estates',
    union: "Students' Union",
    everyone: 'Everyone',
  };

  // Who posted it. Only students are anonymous; the others signed in.
  const AUTHOR_LABELS = { student: 'Anonymous student', rep: 'Course Rep', lecturer: 'Lecturer', staff: 'Staff' };

  // Topic tags, only for General / Other, in three groups for the form
  const TAG_GROUPS = [
    { name: 'Campus & facilities', tags: { library: 'Library', 'study-spaces': 'Study spaces', 'wifi-it': 'Wi-Fi & IT', printing: 'Printing', catering: 'Catering & food', accessibility: 'Accessibility', safety: 'Safety & security' } },
    { name: 'Student life', tags: { clubs: 'Clubs & societies', union: "Students' Union", events: 'Events', travel: 'Travel & transport' } },
    { name: 'Course & career', tags: { careers: 'Placements & careers', communication: 'Communication from staff', organisation: 'Course organisation', site: 'Feedback on this site' } },
  ];
  const TAG_LABELS = Object.assign({}, ...TAG_GROUPS.map((g) => g.tags));
  const STATUS_LABELS = { pending: 'Waiting for review', open: 'Open', planned: 'Planned', done: 'Done', hidden: 'Hidden' };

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

  const STATUS_BADGES = {
    pending: 'text-bg-warning', open: 'text-bg-light border', planned: 'text-bg-info', done: 'text-bg-dark', hidden: 'text-bg-secondary',
  };

  /** Show a status on a badge element. */
  function setStatusBadge(badge, status) {
    badge.className = 'badge status-badge ' + (STATUS_BADGES[status] || 'text-bg-light border');
    badge.textContent = STATUS_LABELS[status] || status;
  }

  /** "Anonymous student" as plain text, or the person's name and a verified role badge. */
  function authorBadge(role, name) {
    if (!role || role === 'student') return el('span', 'author-plain', AUTHOR_LABELS.student);
    const badge = el('span', 'author-badge author-' + role);
    const tick = el('span', null, '✓ ');
    tick.setAttribute('aria-hidden', 'true');
    badge.append(tick, document.createTextNode(AUTHOR_LABELS[role] || role), el('span', 'visually-hidden', ' (verified)'));
    if (!name) return badge;
    const who = el('span', 'author-named');
    who.append(el('span', 'author-name', name), document.createTextNode(' '), badge);
    return who;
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

  /** The official reply box ("Reply from Lecturer"), or null if there isn't one. */
  function buildReply(reply) {
    if (!reply || !reply.text) return null;
    const box = el('div', 'official-reply');
    const label = el('p', 'official-reply-label');
    label.append(document.createTextNode('Reply from '), authorBadge(reply.role, reply.name));
    box.append(label, el('p', 'official-reply-text', reply.text));
    return box;
  }

  /**
   * Build one card inside a responsive grid column.
   *   opts.withActions (default true): voting, comments and report buttons
   */
  function buildCard(s, opts = {}) {
    const withActions = opts.withActions !== false;

    const col = el('div', 'col-12 col-md-6 col-lg-4');
    const card = el('article', 'card h-100 shadow-sm suggestion-card');
    card.dataset.id = s.id;

    const body = el('div', 'card-body d-flex flex-column');

    // Badges row: category + optional module code + status
    const badges = el('div', 'd-flex flex-wrap gap-2 mb-2');
    badges.append(el('span', 'badge cat-badge cat-' + s.category, CATEGORY_LABELS[s.category] || s.category));
    if (s.module_code) {
      badges.append(el('span', 'badge text-bg-light border', s.module_code));
    }
    const statusBadge = el('span', 'badge status-badge');
    statusBadge.dataset.statusBadge = '';
    setStatusBadge(statusBadge, s.status || 'open');
    badges.append(statusBadge);

    // Who posted it, and who it is for
    const meta = el('p', 'card-meta');
    meta.append(el('span', 'meta-key', 'From '), authorBadge(s.author, s.author_name),
      el('span', 'meta-sep', ' · '), el('span', 'meta-key', 'For '), el('span', 'meta-value', AUDIENCE_LABELS[s.audience] || 'Everyone'));

    const message = el('p', 'card-text suggestion-message', s.message);

    // Topic tags (General / Other only)
    let tagRow = null;
    if (Array.isArray(s.tags) && s.tags.length) {
      tagRow = el('ul', 'tag-list list-unstyled d-flex flex-wrap gap-1 mb-2');
      tagRow.setAttribute('aria-label', 'Topics');
      s.tags.forEach((t) => tagRow.append(el('li', 'tag-badge', TAG_LABELS[t] || t)));
    }

    const reply = buildReply(s.reply);
    const spacer = el('div', 'flex-grow-1');

    // Footer: date + upvote count badge + "+1 Upvote" (as in the brief)
    const footer = el('div', 'd-flex align-items-center justify-content-between gap-2 mt-2');
    const date = el('time', 'text-body-secondary small', formatDate(s.created_at));
    date.dateTime = s.created_at;

    const voteGroup = el('div', 'd-flex align-items-center gap-2');
    const count = el('span', 'badge rounded-pill text-bg-secondary fs-6', String(s.upvotes));
    count.dataset.upvoteCount = '';
    voteGroup.append(count, el('span', 'visually-hidden', 'upvotes'));

    body.append(badges, meta, message);
    if (tagRow) body.append(tagRow);
    if (reply) body.append(reply);
    body.append(spacer);

    if (withActions) {
      const up = el('button', 'btn btn-outline-primary btn-sm upvote-btn');
      up.type = 'button';
      up.dataset.vote = 'up';
      up.setAttribute('aria-pressed', 'false');
      // No aria-label: the visible text ("+1 Upvote") is the accessible name,
      // so speech-input users can say what they see (WCAG 2.5.3 Label in Name).
      up.append(el('span', null, '+1 '), el('span', 'vote-label', 'Upvote'),
        el('span', 'visually-hidden', ' for this suggestion'));
      voteGroup.append(up);
    }
    footer.append(date, voteGroup);
    body.append(footer);

    if (withActions) {
      // Second row: −1 Downvote, Comments, Report
      const actions = el('div', 'card-actions');
      const down = el('button', 'btn btn-outline-secondary btn-sm downvote-btn');
      down.type = 'button';
      down.dataset.vote = 'down';
      down.setAttribute('aria-pressed', 'false');
      const downCount = el('span', 'down-count', String(s.downvotes || 0));
      downCount.dataset.downvoteCount = '';
      down.append(el('span', null, '−1 '), el('span', 'vote-label', 'Downvote'), el('span', null, ' ('), downCount, el('span', null, ')'));

      const comments = el('button', 'btn btn-link btn-sm comments-btn');
      comments.type = 'button';
      comments.setAttribute('aria-haspopup', 'dialog');
      const commentCount = el('span', null, String(s.comment_count || 0));
      commentCount.dataset.commentCount = '';
      comments.append(el('span', null, 'Comments ('), commentCount, el('span', null, ')'));
      if (s.reply) comments.append(el('span', 'visually-hidden', ' and official reply'));

      const report = el('button', 'btn btn-link btn-sm report-btn');
      report.type = 'button';
      report.setAttribute('aria-haspopup', 'dialog');
      report.append(el('span', 'report-label', 'Report'), el('span', 'visually-hidden', ' this suggestion'));

      actions.append(down, comments, report);
      body.append(actions);
    }

    card.append(body);
    col.append(card);
    return col;
  }

  window.UI = {
    showToast, showError, buildCard, buildReply, setStatusBadge, authorBadge, formatDate, el,
    CATEGORY_LABELS, STATUS_LABELS, TAG_GROUPS, TAG_LABELS, AUDIENCE_LABELS, AUTHOR_LABELS,
  };
})();
