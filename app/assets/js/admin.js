/**
 * assets/js/admin.js — sign-in and the staff dashboard. (M1)
 *   - sign in as Staff, Lecturer or Course Rep (the server keeps it in a signed, HttpOnly cookie)
 *   - lecturers and course reps see what they can do; staff get the dashboard
 *   - review queue: approve or hide new posts and comments, deal with reports and vote spikes
 *   - pick a period (today, this week, this month, all time) or a date range
 *   - filter by category, who it is for, who posted it, tag and status; export the view as CSV
 *   - change a suggestion's status, write the official reply, reset votes, or delete it
 * All user text goes on the page with textContent, never innerHTML.
 */
(function () {
  'use strict';

  const API = 'api/admin.php';
  const STATUS_API = 'api/status.php';
  const REPLY_API = 'api/reply.php';
  const STATUSES = { pending: 'Waiting for review', open: 'Open', planned: 'Planned', done: 'Done', hidden: 'Hidden' };
  const ABILITIES = {
    lecturer: [
      'Your suggestions and comments show a verified “✓ Lecturer” badge and appear straight away.',
      'Open “Comments” on any suggestion to write the official reply shown on its card.',
      'Tick “Post anonymously instead” if you want to post as a student.',
    ],
    rep: [
      'Your suggestions and comments show a verified “✓ Course Rep” badge and appear straight away.',
      'Use comments to tell students what happened at staff–student meetings.',
      'Tick “Post anonymously instead” if you want to post as a student.',
    ],
  };
  const { el } = UI;

  const loginSection = document.getElementById('login-section');
  const memberSection = document.getElementById('member-section');
  const dashboard = document.getElementById('dashboard');
  const loginForm = document.getElementById('login-form');
  const emailInput = document.getElementById('admin-email');
  const emailError = document.getElementById('admin-email-error');
  const passwordInput = document.getElementById('admin-password');
  const passwordError = document.getElementById('admin-password-error');

  const periodButtons = document.getElementById('period-buttons');
  const dateFrom = document.getElementById('date-from');
  const dateTo = document.getElementById('date-to');
  const dateError = document.getElementById('date-error');
  const categorySelect = document.getElementById('filter-category');
  const statusSelect = document.getElementById('filter-status');
  const tagSelect = document.getElementById('filter-tag');
  const audienceSelect = document.getElementById('filter-audience');
  const authorSelect = document.getElementById('filter-author');
  const periodLabel = document.getElementById('period-label');
  const exportLink = document.getElementById('export-link');
  const rows = document.getElementById('admin-rows');
  const tableEmpty = document.getElementById('table-empty');

  const deleteModalEl = document.getElementById('delete-modal');
  const deleteQuote = deleteModalEl.querySelector('.delete-quote');
  const confirmDelete = document.getElementById('confirm-delete');
  let pendingDelete = null;

  const filters = { from: '', to: '', category: 'all', status: 'all', tag: 'all', audience: 'all', author: 'all', label: 'All time' };

  // Fill the filters from the shared lists (ui.js)
  UI.TAG_GROUPS.forEach((group) => {
    const optgroup = document.createElement('optgroup');
    optgroup.label = group.name;
    Object.entries(group.tags).forEach(([value, label]) => {
      optgroup.append(Object.assign(document.createElement('option'), { value, textContent: label }));
    });
    tagSelect.append(optgroup);
  });
  Object.entries(UI.AUDIENCE_LABELS).forEach(([value, label]) => {
    audienceSelect.append(Object.assign(document.createElement('option'), { value, textContent: label }));
  });
  Object.entries(UI.AUTHOR_LABELS).forEach(([value, label]) => {
    authorSelect.append(Object.assign(document.createElement('option'), { value, textContent: label }));
  });

  // ----- Talking to the server -----

  async function request(url, options = {}) {
    let response;
    try {
      response = await fetch(url, {
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Requested-With': 'fetch' },
        ...options,
      });
    } catch (e) {
      throw new Error('Cannot reach the server. Check your connection and try again.');
    }
    let body;
    try {
      body = await response.json();
    } catch (e) {
      throw new Error('The server sent an unexpected reply (HTTP ' + response.status + ').');
    }
    if (!response.ok || !body.ok) {
      const error = new Error(decode(body.error) || 'Request failed (HTTP ' + response.status + ').');
      error.status = response.status;
      throw error;
    }
    return body.data;
  }

  const post = (url, data) => request(url, { method: 'POST', body: JSON.stringify(data || {}) });

  function decode(text) {
    if (!text) return '';
    return new DOMParser().parseFromString(text, 'text/html').documentElement.textContent;
  }

  function queryString() {
    const params = new URLSearchParams({
      category: filters.category, status: filters.status, tag: filters.tag, audience: filters.audience, author: filters.author,
    });
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
    return params.toString();
  }

  // ----- Dates (UK time, so "today" matches the clock in London) -----

  function ukToday() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date()); // YYYY-MM-DD
  }

  function addDays(ymd, days) {
    const d = new Date(ymd + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  function periodRange(period) {
    const today = ukToday();
    if (period === 'today') return { from: today, to: today, label: 'Today' };
    if (period === 'week') {
      const weekday = new Date(today + 'T12:00:00Z').getUTCDay(); // 0 = Sunday
      return { from: addDays(today, -((weekday + 6) % 7)), to: today, label: 'This week (from Monday)' };
    }
    if (period === 'month') return { from: today.slice(0, 8) + '01', to: today, label: 'This month' };
    return { from: '', to: '', label: 'All time' };
  }

  function prettyDate(ymd) {
    return new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }

  function formatWhen(iso) {
    const d = new Date(iso);
    return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
  }

  // ----- Sign in / out -----

  function setNavLink(info) {
    document.querySelectorAll('[data-signin-link]').forEach((link) => {
      link.textContent = info && info.loggedIn ? (info.name || info.roleLabel) : 'Sign in';
      if (info && info.loggedIn) {
        link.append(Object.assign(document.createElement('span'), { className: 'nav-verified', textContent: ' ✓' }));
        link.lastChild.setAttribute('aria-hidden', 'true');
        link.append(Object.assign(document.createElement('span'), { className: 'visually-hidden', textContent: ' (signed in)' }));
      }
    });
  }

  function show(info) {
    const role = info && info.loggedIn ? info.role : null;
    loginSection.hidden = role !== null;
    memberSection.hidden = role === null || role === 'staff';
    dashboard.hidden = role !== 'staff';
    setNavLink(info);
    if (role === 'staff') {
      loadDashboard();
    } else if (role) {
      document.getElementById('member-title').textContent = 'You\'re signed in as ' + (info.name || info.roleLabel);
      document.getElementById('member-role-line').textContent =
        (info.email ? info.email + ' · ' + info.roleLabel + '. ' : '') +
        'Students stay anonymous. Your posts show your name and a verified badge so everyone knows they come from a ' + info.roleLabel.toLowerCase() + '.';
      document.getElementById('member-abilities').replaceChildren(...(ABILITIES[role] || []).map((t) => el('li', null, t)));
    } else {
      passwordInput.value = '';
    }
  }

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const emailProblem = !email ? 'Please enter your university email.'
      : (!emailInput.checkValidity() ? 'Please enter an email address like name@lsbu.ac.uk.' : '');
    emailInput.classList.toggle('is-invalid', emailProblem !== '');
    emailError.textContent = emailProblem;
    const passwordProblem = password ? '' : 'Please enter your password.';
    passwordInput.classList.toggle('is-invalid', passwordProblem !== '');
    passwordError.textContent = passwordProblem;
    if (emailProblem || passwordProblem) {
      (emailProblem ? emailInput : passwordInput).focus();
      return;
    }
    const button = loginForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const info = await post(API + '?action=login', { email, password });
      passwordInput.classList.remove('is-invalid');
      passwordError.textContent = '';
      show(info);
      UI.showToast('Signed in as ' + (info.name || info.roleLabel) + ' (' + info.roleLabel + ').');
      if (info.role !== 'staff') document.getElementById('member-title').focus();
    } catch (err) {
      passwordInput.classList.add('is-invalid');
      passwordError.textContent = err.status === 401 ? 'That email and password don\'t match an account.' : err.message;
      passwordInput.select();
    } finally {
      button.disabled = false;
    }
  });

  emailInput.addEventListener('input', () => {
    emailInput.classList.remove('is-invalid');
    emailError.textContent = '';
  });

  passwordInput.addEventListener('input', () => {
    passwordInput.classList.remove('is-invalid');
    passwordError.textContent = '';
  });

  async function signOut() {
    try {
      await post(API + '?action=logout');
    } catch (e) {
      /* the cookie runs out anyway */
    }
    show(null);
    emailInput.focus();
    UI.showToast('Signed out.');
  }
  document.getElementById('logout-btn').addEventListener('click', signOut);
  document.getElementById('member-logout').addEventListener('click', signOut);

  // If staff are no longer signed in (cookie expired), go back to the sign-in form.
  function handleError(err) {
    if (err.status === 401) {
      show(null);
      UI.showError('Your sign-in has expired. Please sign in again.');
    } else {
      UI.showError(err.message);
    }
  }

  // ----- Filters -----

  function setPeriodButton(period) {
    periodButtons.querySelectorAll('button').forEach((b) => {
      const on = b.dataset.period === period;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  periodButtons.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-period]');
    if (!button) return;
    const range = periodRange(button.dataset.period);
    Object.assign(filters, range);
    dateFrom.value = range.from;
    dateTo.value = range.to;
    clearDateError();
    setPeriodButton(button.dataset.period);
    loadDashboard();
  });

  function clearDateError() {
    dateError.textContent = '';
    dateFrom.classList.remove('is-invalid');
    dateTo.classList.remove('is-invalid');
  }

  // Date range validation: both dates, start before end, nothing in the future
  document.getElementById('apply-dates').addEventListener('click', () => {
    clearDateError();
    const from = dateFrom.value;
    const to = dateTo.value;
    const today = ukToday();
    let problem = '';
    let field = null;
    if (!from) { problem = 'Choose a start date.'; field = dateFrom; }
    else if (!to) { problem = 'Choose an end date.'; field = dateTo; }
    else if (from > to) { problem = 'The start date must be on or before the end date.'; field = dateFrom; }
    else if (to > today) { problem = 'The end date can\'t be in the future.'; field = dateTo; }
    if (problem) {
      dateError.textContent = problem;
      field.classList.add('is-invalid');
      field.focus();
      return;
    }
    Object.assign(filters, { from, to, label: prettyDate(from) + ' to ' + prettyDate(to) });
    setPeriodButton('');
    loadDashboard();
  });

  [[categorySelect, 'category'], [statusSelect, 'status'], [tagSelect, 'tag'], [audienceSelect, 'audience'], [authorSelect, 'author']]
    .forEach(([select, key]) => select.addEventListener('change', () => { filters[key] = select.value; loadDashboard(); }));

  // ----- Dashboard -----

  let latest = 0;

  async function loadDashboard() {
    const thisRequest = ++latest;
    exportLink.href = API + '?action=export&' + queryString();
    periodLabel.textContent = 'Loading…';
    loadQueue();
    try {
      const data = await request(API + '?action=list&' + queryString());
      if (thisRequest !== latest) return;
      renderStats(data.stats);
      renderRows(data.items);
      const extra = [];
      if (filters.category !== 'all') extra.push(categorySelect.selectedOptions[0].textContent);
      if (filters.audience !== 'all') extra.push('for ' + UI.AUDIENCE_LABELS[filters.audience]);
      if (filters.author !== 'all') extra.push('from ' + UI.AUTHOR_LABELS[filters.author]);
      if (filters.status !== 'all') extra.push(statusSelect.selectedOptions[0].textContent);
      if (filters.tag !== 'all') extra.push('#' + UI.TAG_LABELS[filters.tag]);
      periodLabel.textContent = filters.label + (extra.length ? ' · ' + extra.join(' · ') : '') + ' · ' + data.stats.total + ' suggestion' + (data.stats.total === 1 ? '' : 's');
    } catch (err) {
      if (thisRequest !== latest) return;
      periodLabel.textContent = 'Could not load suggestions.';
      handleError(err);
    }
  }

  function renderStats(stats) {
    document.getElementById('stat-total').textContent = stats.total;
    document.getElementById('stat-votes').textContent = stats.votes + ' / ' + stats.downvotes;
    document.getElementById('stat-comments').textContent = stats.comments;
    document.getElementById('stat-reported').textContent = stats.reported;
    document.getElementById('stat-progress').textContent = stats.byStatus.planned + ' / ' + stats.byStatus.done;
    document.getElementById('stat-hidden').textContent = stats.byStatus.hidden;

    // Category bars: width = share of the suggestions in this view
    const bars = document.getElementById('category-bars');
    bars.replaceChildren(...Object.keys(UI.CATEGORY_LABELS).map((key) => {
      const count = stats.byCategory[key] || 0;
      const percent = stats.total ? Math.round((count / stats.total) * 100) : 0;
      const row = el('div', 'bar-row');
      const track = el('span', 'bar-track');
      track.setAttribute('role', 'img');
      track.setAttribute('aria-label', UI.CATEGORY_LABELS[key] + ': ' + count + ' (' + percent + '%)');
      const fill = el('span', 'bar-fill bar-' + key);
      fill.style.width = percent + '%';
      track.append(fill);
      row.append(el('span', 'bar-label', UI.CATEGORY_LABELS[key]), track, el('span', 'bar-value', String(count)));
      return row;
    }));

    // Status chips: Waiting 1 · Open 4 · Planned 1 · Done 1 · Hidden 0
    const summary = document.getElementById('status-summary');
    summary.replaceChildren(...Object.keys(STATUSES).map((key) => {
      const chip = el('span', 'status-chip');
      chip.append(document.createTextNode(STATUSES[key]), el('strong', null, String(stats.byStatus[key] || 0)));
      return chip;
    }));

    // Most used topic tags (General / Other)
    const tagSummary = document.getElementById('tag-summary');
    const tagEntries = Object.entries(stats.byTag || {});
    if (!tagEntries.length) {
      tagSummary.replaceChildren(el('span', 'text-body-secondary small', 'No tagged suggestions in this view.'));
    } else {
      tagSummary.replaceChildren(...tagEntries.slice(0, 6).map(([tag, count]) => {
        const chip = el('button', 'status-chip tag-filter-chip');
        chip.type = 'button';
        chip.title = 'Show only ' + (UI.TAG_LABELS[tag] || tag);
        chip.append(document.createTextNode(UI.TAG_LABELS[tag] || tag), el('strong', null, String(count)));
        chip.addEventListener('click', () => {
          tagSelect.value = tag;
          filters.tag = tag;
          loadDashboard();
        });
        return chip;
      }));
    }

    const top = document.getElementById('top-list');
    if (!stats.top.length) {
      top.replaceChildren(el('li', 'text-body-secondary list-unstyled', 'Nothing yet in this period.'));
    } else {
      top.replaceChildren(...stats.top.map((s) => {
        const li = el('li');
        li.append(el('span', 'badge rounded-pill text-bg-secondary me-2', String(s.upvotes)), document.createTextNode(s.message));
        return li;
      }));
    }
  }

  function smallButton(text, className, onClick, label) {
    const button = el('button', 'btn btn-sm ' + className, text);
    button.type = 'button';
    if (label) button.append(el('span', 'visually-hidden', ' ' + label));
    button.addEventListener('click', onClick);
    return button;
  }

  function renderRows(items) {
    tableEmpty.hidden = items.length > 0;
    rows.replaceChildren(...items.map((s) => {
      const tr = el('tr', s.status === 'hidden' ? 'row-hidden' : (s.status === 'pending' ? 'row-pending' : ''));

      const when = el('td', 'text-nowrap small', formatWhen(s.created_at));

      const who = el('td', 'small');
      who.append(UI.authorBadge(s.author, s.author_name), el('span', 'd-block text-body-secondary', 'For ' + (UI.AUDIENCE_LABELS[s.audience] || 'Everyone')));

      const cat = el('td', 'small', UI.CATEGORY_LABELS[s.category] || s.category);
      if (s.module_code) cat.append(el('span', 'd-block text-body-secondary', s.module_code));

      const msg = el('td', 'admin-message', s.message);
      if (Array.isArray(s.tags) && s.tags.length) {
        const tagLine = el('span', 'd-flex flex-wrap gap-1 mt-1');
        s.tags.forEach((t) => tagLine.append(el('span', 'tag-badge', UI.TAG_LABELS[t] || t)));
        msg.append(tagLine);
      }
      const visibleComments = (s.comments || []).filter((c) => c.status === 'visible').length;
      const notes = [];
      if (visibleComments) notes.push(visibleComments + ' comment' + (visibleComments === 1 ? '' : 's'));
      if (s.reply) notes.push('Official reply: “' + s.reply.text + '”');
      if (notes.length) msg.append(el('span', 'd-block small text-body-secondary mt-1', notes.join(' · ')));

      const votes = el('td', 'text-end text-nowrap', s.upvotes + ' / ' + s.downvotes);
      if (s.recent_votes >= 15) votes.append(el('span', 'd-block small text-danger fw-semibold', s.recent_votes + ' in the last hour'));
      const reports = el('td', 'text-end', String(s.reports || 0));
      if (s.reports) reports.classList.add('text-danger', 'fw-semibold');

      const statusCell = el('td');
      const select = el('select', 'form-select form-select-sm status-select');
      select.setAttribute('aria-label', 'Status');
      Object.entries(STATUSES).forEach(([value, label]) => {
        const option = Object.assign(document.createElement('option'), { value, textContent: label });
        option.selected = value === (s.status || 'open');
        select.append(option);
      });
      select.addEventListener('change', () => changeStatus(s, select.value, select));
      statusCell.append(select);

      const actions = el('td', 'text-end');
      const group = el('div', 'd-flex flex-wrap justify-content-end gap-1');
      group.append(
        smallButton(s.reply ? 'Edit reply' : 'Reply', 'btn-outline-primary', () => openReply(s)),
        smallButton('Reset votes', 'btn-outline-secondary', () => resetVotes(s)),
        smallButton('Delete', 'btn-outline-danger', () => askDelete(s)),
      );
      actions.append(group);

      tr.append(when, who, cat, msg, votes, reports, statusCell, actions);
      return tr;
    }));
  }

  async function changeStatus(s, status, select) {
    const previous = s.status || 'open';
    if (select) select.disabled = true;
    try {
      const result = await post(STATUS_API, { id: s.id, status });
      s.status = result.status;
      UI.showToast(result.status === 'hidden' ? 'Hidden from the public Wishlist.'
        : (previous === 'pending' && result.status === 'open' ? 'Approved: it is now on the Wishlist.' : 'Status changed to ' + STATUSES[result.status] + '.'));
      loadDashboard(); // refresh the totals and the queue
    } catch (err) {
      if (select) select.value = previous;
      handleError(err);
    } finally {
      if (select) select.disabled = false;
    }
  }

  async function resetVotes(s) {
    try {
      await post(API + '?action=reset_votes', { id: s.id });
      UI.showToast('Votes reset to 0. Everyone can vote on it again.');
      loadDashboard();
    } catch (err) {
      handleError(err);
    }
  }

  // ----- Review queue -----

  let queueRequest = 0;

  async function loadQueue() {
    const thisRequest = ++queueRequest;
    try {
      const q = await request(API + '?action=queue');
      if (thisRequest !== queueRequest) return;
      renderQueue(q);
    } catch (err) {
      if (thisRequest !== queueRequest) return;
      if (err.status === 401) handleError(err);
    }
  }

  document.getElementById('queue-refresh').addEventListener('click', loadDashboard);

  function queueItem(text, metaNodes, buttons) {
    const li = el('li', 'queue-item');
    const meta = el('p', 'queue-meta small mb-1');
    meta.append(...metaNodes);
    const actions = el('div', 'd-flex flex-wrap gap-1 mt-2');
    actions.append(...buttons);
    li.append(meta, el('p', 'queue-text mb-0', text), actions);
    return li;
  }

  function postMeta(s, extra) {
    const nodes = [UI.authorBadge(s.author, s.author_name), document.createTextNode(' · For ' + (UI.AUDIENCE_LABELS[s.audience] || 'Everyone')
      + ' · ' + (UI.CATEGORY_LABELS[s.category] || s.category) + ' · ' + formatWhen(s.created_at))];
    if (extra) nodes.push(el('strong', 'text-danger', ' · ' + extra));
    return nodes;
  }

  function fillGroup(listId, countId, items, build) {
    const list = document.getElementById(listId);
    document.getElementById(countId).textContent = '(' + items.length + ')';
    list.replaceChildren(...(items.length ? items.map(build) : [el('li', 'text-body-secondary small', 'None.')]));
  }

  function renderQueue(q) {
    const total = q.posts.length + q.comments.length + q.reported.length + q.spikes.length;
    document.getElementById('queue-count').textContent = total;
    document.getElementById('queue-empty').hidden = total > 0;
    document.getElementById('queue-groups').hidden = total === 0;

    fillGroup('queue-posts', 'queue-posts-count', q.posts, (s) => queueItem(s.message,
      postMeta(s, s.reports ? s.reports + ' report' + (s.reports === 1 ? '' : 's') + ': taken down for review' : ''), [
        smallButton('Approve', 'btn-success', () => changeStatus(s, 'open'), 'suggestion'),
        smallButton('Hide', 'btn-outline-danger', () => changeStatus(s, 'hidden'), 'suggestion'),
      ]));

    fillGroup('queue-comments', 'queue-comments-count', q.comments, (c) => {
      const meta = [UI.authorBadge(c.author, c.author_name), document.createTextNode(' · ' + formatWhen(c.created_at) + ' · on “' + c.suggestion + '”')];
      return queueItem(c.message, meta, [
        smallButton('Approve', 'btn-success', () => moderateComment(c, 'visible'), 'comment'),
        smallButton('Hide', 'btn-outline-danger', () => moderateComment(c, 'hidden'), 'comment'),
        smallButton('Delete', 'btn-outline-secondary', () => moderateComment(c, null), 'comment'),
      ]);
    });

    fillGroup('queue-reported', 'queue-reported-count', q.reported, (s) => queueItem(s.message,
      postMeta(s, s.reports + ' report' + (s.reports === 1 ? '' : 's')), [
        smallButton('Keep it', 'btn-outline-success', () => clearReports(s), '(clear the reports)'),
        smallButton('Hide', 'btn-outline-danger', () => changeStatus(s, 'hidden'), 'suggestion'),
      ]));

    fillGroup('queue-spikes', 'queue-spikes-count', q.spikes, (s) => queueItem(s.message,
      postMeta(s, s.recent_votes + ' votes in the last hour'), [
        smallButton('Reset votes', 'btn-outline-danger', () => resetVotes(s)),
      ]));
  }

  async function moderateComment(c, status) {
    try {
      if (status) {
        await post(API + '?action=comment_status', { id: c.suggestion_id, comment_id: c.id, status });
        UI.showToast(status === 'visible' ? 'Comment approved.' : 'Comment hidden.');
      } else {
        await post(API + '?action=comment_delete', { id: c.suggestion_id, comment_id: c.id });
        UI.showToast('Comment deleted.');
      }
      loadDashboard();
    } catch (err) {
      handleError(err);
    }
  }

  async function clearReports(s) {
    try {
      await post(API + '?action=clear_reports', { id: s.id });
      UI.showToast('Reports cleared. The suggestion stays up.');
      loadDashboard();
    } catch (err) {
      handleError(err);
    }
  }

  // ----- Official reply from the dashboard -----

  const replyModalEl = document.getElementById('staff-reply-modal');
  const replyForm = document.getElementById('staff-reply-form');
  const replyText = document.getElementById('staff-reply-text');
  const replyError = document.getElementById('staff-reply-error');
  const replyRemove = document.getElementById('staff-reply-remove');
  let replying = null;

  function openReply(s) {
    replying = s;
    replyModalEl.querySelector('.staff-reply-quote').textContent = s.message;
    replyText.value = s.reply ? s.reply.text : '';
    replyText.classList.remove('is-invalid');
    replyError.textContent = '';
    replyRemove.hidden = !s.reply;
    bootstrap.Modal.getOrCreateInstance(replyModalEl).show();
  }

  replyModalEl.addEventListener('shown.bs.modal', () => replyText.focus());
  replyText.addEventListener('input', () => { replyText.classList.remove('is-invalid'); replyError.textContent = ''; });

  async function saveReply(remove) {
    if (!replying) return;
    const text = replyText.value.trim();
    if (!remove && (text.length < 2 || text.length > 500)) {
      replyText.classList.add('is-invalid');
      replyError.textContent = 'The reply must be 2 to 500 characters.';
      replyText.focus();
      return;
    }
    try {
      await post(REPLY_API, remove ? { id: replying.id, remove: true } : { id: replying.id, text });
      bootstrap.Modal.getOrCreateInstance(replyModalEl).hide();
      UI.showToast(remove ? 'Official reply removed.' : 'Official reply saved. It shows on the card.');
      loadDashboard();
    } catch (err) {
      if (err.status === 400 || err.status === 422) {
        replyText.classList.add('is-invalid');
        replyError.textContent = err.message;
      } else {
        bootstrap.Modal.getOrCreateInstance(replyModalEl).hide();
        handleError(err);
      }
    }
  }

  replyForm.addEventListener('submit', (event) => { event.preventDefault(); saveReply(false); });
  replyRemove.addEventListener('click', () => saveReply(true));

  // ----- Delete -----

  function askDelete(s) {
    pendingDelete = s;
    deleteQuote.textContent = s.message;
    bootstrap.Modal.getOrCreateInstance(deleteModalEl).show();
  }

  confirmDelete.addEventListener('click', async () => {
    if (!pendingDelete) return;
    confirmDelete.disabled = true;
    try {
      await post(API + '?action=delete', { id: pendingDelete.id });
      bootstrap.Modal.getOrCreateInstance(deleteModalEl).hide();
      UI.showToast('Suggestion deleted.');
      loadDashboard();
    } catch (err) {
      bootstrap.Modal.getOrCreateInstance(deleteModalEl).hide();
      handleError(err);
    } finally {
      confirmDelete.disabled = false;
      pendingDelete = null;
    }
  });

  // ----- Start: signed in already? -----
  dateTo.max = ukToday();
  dateFrom.max = ukToday();
  request(API + '?action=session')
    .then(show)
    .catch(() => show(null));
})();
