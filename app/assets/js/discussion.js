/**
 * assets/js/discussion.js — comments, official replies and reports. (M3)
 *   Discussion.attach(card, suggestion)   wires a card's "Comments" and "Report" buttons
 *
 * Comments open in a dialog with the suggestion, its official reply and the comments.
 *   - Students comment anonymously; their comments wait for a moderator.
 *   - Signed-in course reps, lecturers and staff appear straight away, with their role.
 *   - Lecturers and staff can also write the official reply.
 * Report opens a small dialog asking why. Each browser can report a post once.
 * All text goes on the page with textContent, never innerHTML.
 */
(function () {
  'use strict';

  const COMMENT_MIN = 2;
  const COMMENT_MAX = 300;
  const REPLY_MIN = 2;
  const REPLY_MAX = 500;
  const REPORTED_KEY = 'feedbackbox.reported';

  const modalEl = document.getElementById('discussion-modal');
  const reportEl = document.getElementById('report-modal');
  if (!modalEl || !reportEl) {
    window.Discussion = { attach() {} };
    return;
  }

  const { el } = UI;
  let session = { loggedIn: false, role: null, roleLabel: null };
  Session.ready.then((info) => { session = info; });

  // ----- Remember which posts this browser has reported -----
  function loadReported() {
    try {
      const list = JSON.parse(localStorage.getItem(REPORTED_KEY) || '[]');
      return new Set(Array.isArray(list) ? list : []);
    } catch (e) {
      return new Set();
    }
  }
  const reported = loadReported();
  function saveReported() {
    try { localStorage.setItem(REPORTED_KEY, JSON.stringify([...reported])); } catch (e) { /* ignore */ }
  }

  // ----- The comments dialog -----
  const quote = modalEl.querySelector('.discussion-quote');
  const metaLine = modalEl.querySelector('.discussion-meta');
  const replyHolder = modalEl.querySelector('.discussion-reply');
  const replyForm = document.getElementById('reply-form');
  const replyText = document.getElementById('reply-text');
  const replyError = document.getElementById('reply-text-error');
  const removeReplyBtn = document.getElementById('remove-reply');
  const list = document.getElementById('comment-list');
  const listStatus = document.getElementById('comment-status');
  const form = document.getElementById('comment-form');
  const textarea = document.getElementById('comment-text');
  const counter = document.getElementById('comment-counter');
  const commentError = document.getElementById('comment-text-error');
  const anonWrap = document.getElementById('comment-anon-wrap');
  const anonBox = document.getElementById('comment-anonymous');
  const postingAs = document.getElementById('comment-posting-as');

  let current = null;       // { suggestion, card }

  function renderComments(comments) {
    if (!comments.length) {
      list.replaceChildren();
      listStatus.textContent = 'No comments yet. Be the first to add one.';
      return;
    }
    listStatus.textContent = comments.length + ' comment' + (comments.length === 1 ? '' : 's');
    list.replaceChildren(...comments.map((c) => {
      const li = el('li', 'comment');
      const head = el('p', 'comment-head');
      const when = el('time', 'text-body-secondary', UI.formatDate(c.created_at));
      when.dateTime = c.created_at;
      head.append(UI.authorBadge(c.author, c.author_name), el('span', 'meta-sep', ' · '), when);
      li.append(head, el('p', 'comment-text', c.message));
      return li;
    }));
  }

  function renderReply(s) {
    const box = UI.buildReply(s.reply);
    replyHolder.replaceChildren(...(box ? [box] : []));
    const canReply = session.role === 'lecturer' || session.role === 'staff';
    replyForm.hidden = !canReply;
    if (canReply) {
      replyText.value = s.reply ? s.reply.text : '';
      removeReplyBtn.hidden = !s.reply;
      replyForm.querySelector('button[type="submit"]').textContent = s.reply ? 'Update official reply' : 'Post official reply';
    }
    clearError(replyText, replyError);
  }

  function updatePostingAs() {
    const verified = session.loggedIn && session.role;
    anonWrap.hidden = !verified;
    if (verified && !anonBox.checked) {
      postingAs.textContent = 'Commenting as ' + (session.name || session.roleLabel) + ' (' + session.roleLabel + ', verified). It appears straight away.';
    } else {
      postingAs.textContent = 'Commenting anonymously. A moderator checks student comments before they appear.';
    }
  }

  function updateCounter() {
    const len = textarea.value.trim().length;
    counter.textContent = len + ' / ' + COMMENT_MAX + ' characters';
    counter.classList.toggle('counter-invalid', len > COMMENT_MAX);
  }

  function showError(field, holder, message) {
    field.classList.add('is-invalid');
    field.setAttribute('aria-invalid', 'true');
    holder.textContent = message;
    field.focus();
  }

  function clearError(field, holder) {
    field.classList.remove('is-invalid');
    field.removeAttribute('aria-invalid');
    holder.textContent = '';
  }

  async function openComments(s, card) {
    current = { suggestion: s, card };
    quote.textContent = s.message;
    metaLine.replaceChildren(el('span', 'meta-key', 'From '), UI.authorBadge(s.author, s.author_name),
      el('span', 'meta-sep', ' · '), el('span', 'meta-key', 'For '), el('span', null, UI.AUDIENCE_LABELS[s.audience] || 'Everyone'));
    session = await Session.ready;
    renderReply(s);
    form.reset();
    clearError(textarea, commentError);
    updateCounter();
    updatePostingAs();
    list.replaceChildren();
    listStatus.textContent = 'Loading comments…';
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
    try {
      const comments = await Api.getComments(s.id);
      if (current && current.suggestion === s) renderComments(comments);
    } catch (err) {
      listStatus.textContent = 'Comments could not be loaded. ' + err.message;
    }
  }

  textarea.addEventListener('input', () => {
    updateCounter();
    if (textarea.classList.contains('is-invalid')) clearError(textarea, commentError);
  });
  anonBox.addEventListener('change', updatePostingAs);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!current) return;
    if (!(await Join.ensure())) return;               // class code needed to comment
    const message = textarea.value.trim();
    if (message.length < COMMENT_MIN) return showError(textarea, commentError, 'Please write a comment (at least ' + COMMENT_MIN + ' characters).');
    if (message.length > COMMENT_MAX) return showError(textarea, commentError, 'Too long: maximum ' + COMMENT_MAX + ' characters.');

    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = await Api.addComment(current.suggestion.id, message, {
        website: form.elements.website.value,
        anonymous: anonBox.checked,
      });
      form.reset();
      updateCounter();
      updatePostingAs();
      if (result.pending) {
        listStatus.textContent = 'Thanks! Your comment will appear once a moderator approves it.';
        UI.showToast('Comment sent for review.');
      } else {
        const comments = await Api.getComments(current.suggestion.id);
        renderComments(comments);
        current.suggestion.comment_count = comments.length;
        const countEl = current.card.querySelector('[data-comment-count]');
        if (countEl) countEl.textContent = comments.length;
        UI.showToast('Comment posted.');
      }
    } catch (err) {
      if (err.status === 400 || err.status === 422) showError(textarea, commentError, err.message);
      else if (!Join.handle(err)) UI.showError(err.message);
    } finally {
      button.disabled = false;
      // Disabling the button dropped keyboard focus: put it back in the dialog
      if (modalEl.classList.contains('show') && !modalEl.contains(document.activeElement)) textarea.focus();
    }
  });

  // Official reply (lecturers and staff)
  replyText.addEventListener('input', () => clearError(replyText, replyError));

  async function saveReply(remove) {
    if (!current) return;
    const s = current.suggestion;
    const text = replyText.value.trim();
    if (!remove && (text.length < REPLY_MIN || text.length > REPLY_MAX)) {
      return showError(replyText, replyError, 'The reply must be ' + REPLY_MIN + ' to ' + REPLY_MAX + ' characters.');
    }
    try {
      const result = remove ? await Api.removeReply(s.id) : await Api.reply(s.id, text);
      s.reply = result.reply;
      renderReply(s);
      // Update the card on the page too
      const old = current.card.querySelector('.official-reply');
      const box = UI.buildReply(s.reply);
      if (old && box) old.replaceWith(box);
      else if (old) old.remove();
      else if (box) current.card.querySelector('.flex-grow-1').before(box);
      UI.showToast(remove ? 'Official reply removed.' : 'Official reply posted.');
      replyText.focus();
    } catch (err) {
      if (err.status === 400 || err.status === 422) showError(replyText, replyError, err.message);
      else UI.showError(err.message);
    }
  }

  replyForm.addEventListener('submit', (event) => { event.preventDefault(); saveReply(false); });
  removeReplyBtn.addEventListener('click', () => saveReply(true));

  // ----- The report dialog -----
  const reportForm = document.getElementById('report-form');
  const reportError = document.getElementById('report-error');
  let reporting = null;

  function markReported(card) {
    const button = card.querySelector('.report-btn');
    if (!button) return;
    button.disabled = true;
    button.querySelector('.report-label').textContent = 'Reported';
  }

  async function openReport(s, card) {
    if (!(await Join.ensure())) return;               // class code needed to report
    reporting = { suggestion: s, card };
    reportForm.reset();
    reportError.textContent = '';
    reportEl.querySelector('.report-quote').textContent = s.message;
    bootstrap.Modal.getOrCreateInstance(reportEl).show();
  }

  reportForm.addEventListener('change', () => { reportError.textContent = ''; });

  reportForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!reporting) return;
    const choice = reportForm.querySelector('input[name="reason"]:checked');
    if (!choice) {
      reportError.textContent = 'Please choose a reason.';
      reportForm.querySelector('input[name="reason"]').focus();
      return;
    }
    const button = reportForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = await Api.report(reporting.suggestion.id, choice.value);
      reported.add(reporting.suggestion.id);
      saveReported();
      markReported(reporting.card);
      bootstrap.Modal.getOrCreateInstance(reportEl).hide();
      UI.showToast(result.underReview
        ? 'Thanks. This post has been taken down until a moderator checks it.'
        : 'Thanks. A moderator will take a look.');
    } catch (err) {
      bootstrap.Modal.getOrCreateInstance(reportEl).hide();
      if (err.code === 'already_reported') {
        reported.add(reporting.suggestion.id);
        saveReported();
        markReported(reporting.card);
        UI.showToast(err.message);
      } else if (!Join.handle(err)) {
        UI.showError(err.message);
      }
    } finally {
      button.disabled = false;
    }
  });

  /** Wire up one card's Comments and Report buttons. */
  function attach(card, s) {
    const commentsBtn = card.querySelector('.comments-btn');
    const reportBtn = card.querySelector('.report-btn');
    if (commentsBtn) commentsBtn.addEventListener('click', () => openComments(s, card));
    if (reportBtn) {
      if (reported.has(s.id)) markReported(card);
      else reportBtn.addEventListener('click', () => openReport(s, card));
    }
  }

  window.Discussion = { attach };
})();
