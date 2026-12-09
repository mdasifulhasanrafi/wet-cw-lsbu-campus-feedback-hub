/**
 * assets/js/admin.js — staff dashboard. (M1)
 *   - log in / log out (the server keeps the login in a signed, HttpOnly cookie)
 *   - pick a period (today, this week, this month, all time) or a date range
 *   - filter by category and status, see totals, export the same view as CSV
 *   - change a suggestion's status, hide spam, or delete it
 * All user text goes on the page with textContent, never innerHTML.
 */
(function () {
  'use strict';

  const API = 'api/admin.php';
  const STATUS_API = 'api/status.php';
  const STATUSES = { open: 'Open', planned: 'Planned', done: 'Done', hidden: 'Hidden' };

  const loginSection = document.getElementById('login-section');
  const dashboard = document.getElementById('dashboard');
  const loginForm = document.getElementById('login-form');
  const passwordInput = document.getElementById('admin-password');
  const passwordError = document.getElementById('admin-password-error');

  const periodButtons = document.getElementById('period-buttons');
  const dateFrom = document.getElementById('date-from');
  const dateTo = document.getElementById('date-to');
  const dateError = document.getElementById('date-error');
  const categorySelect = document.getElementById('filter-category');
  const statusSelect = document.getElementById('filter-status');
  const tagSelect = document.getElementById('filter-tag');
  const periodLabel = document.getElementById('period-label');
  const exportLink = document.getElementById('export-link');
  const rows = document.getElementById('admin-rows');
  const tableEmpty = document.getElementById('table-empty');

  const deleteModalEl = document.getElementById('delete-modal');
  const deleteQuote = deleteModalEl.querySelector('.delete-quote');
  const confirmDelete = document.getElementById('confirm-delete');
  let pendingDelete = null;

  const filters = { from: '', to: '', category: 'all', status: 'all', tag: 'all', label: 'All time' };

  // Fill the tag filter from the shared tag list (ui.js)
  UI.TAG_GROUPS.forEach((group) => {
    const optgroup = document.createElement('optgroup');
    optgroup.label = group.name;
    Object.entries(group.tags).forEach(([value, label]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      optgroup.append(option);
    });
    tagSelect.append(optgroup);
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

  function decode(text) {
    if (!text) return '';
    return new DOMParser().parseFromString(text, 'text/html').documentElement.textContent;
  }

  function queryString() {
    const params = new URLSearchParams({ category: filters.category, status: filters.status, tag: filters.tag });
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

  // ----- Login -----

  function showDashboard(on) {
    loginSection.hidden = on;
    dashboard.hidden = !on;
    if (on) {
      loadDashboard();
    } else {
      passwordInput.value = '';
      passwordInput.focus();
    }
  }

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const password = passwordInput.value;
    if (!password) {
      passwordInput.classList.add('is-invalid');
      passwordError.textContent = 'Please enter the staff password.';
      passwordInput.focus();
      return;
    }
    const button = loginForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await request(API + '?action=login', { method: 'POST', body: JSON.stringify({ password }) });
      passwordInput.classList.remove('is-invalid');
      passwordError.textContent = '';
      showDashboard(true);
      UI.showToast('Logged in.');
    } catch (err) {
      passwordInput.classList.add('is-invalid');
      passwordError.textContent = err.status === 401 ? 'That password is not right.' : err.message;
      passwordInput.select();
    } finally {
      button.disabled = false;
    }
  });

  passwordInput.addEventListener('input', () => {
    passwordInput.classList.remove('is-invalid');
    passwordError.textContent = '';
  });

  document.getElementById('logout-btn').addEventListener('click', async () => {
    try {
      await request(API + '?action=logout', { method: 'POST' });
    } catch (e) {
      /* the cookie runs out anyway */
    }
    showDashboard(false);
    UI.showToast('Logged out.');
  });

  // If staff are no longer logged in (cookie expired), go back to the login form.
  function handleError(err) {
    if (err.status === 401) {
      showDashboard(false);
      UI.showError('Your staff login has expired. Please log in again.');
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

  categorySelect.addEventListener('change', () => { filters.category = categorySelect.value; loadDashboard(); });
  statusSelect.addEventListener('change', () => { filters.status = statusSelect.value; loadDashboard(); });
  tagSelect.addEventListener('change', () => { filters.tag = tagSelect.value; loadDashboard(); });

  // ----- Dashboard -----

  let latest = 0;

  async function loadDashboard() {
    const thisRequest = ++latest;
    exportLink.href = API + '?action=export&' + queryString();
    periodLabel.textContent = 'Loading…';
    try {
      const data = await request(API + '?action=list&' + queryString());
      if (thisRequest !== latest) return;
      renderStats(data.stats);
      renderRows(data.items);
      const extra = [];
      if (filters.category !== 'all') extra.push(categorySelect.selectedOptions[0].textContent);
      if (filters.status !== 'all') extra.push(STATUSES[filters.status]);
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
    document.getElementById('stat-votes').textContent = stats.votes;
    document.getElementById('stat-progress').textContent = stats.byStatus.planned + ' / ' + stats.byStatus.done;
    document.getElementById('stat-hidden').textContent = stats.byStatus.hidden;

    // Category bars: width = share of the suggestions in this view
    const bars = document.getElementById('category-bars');
    bars.replaceChildren(...Object.keys(UI.CATEGORY_LABELS).map((key) => {
      const count = stats.byCategory[key] || 0;
      const percent = stats.total ? Math.round((count / stats.total) * 100) : 0;
      const row = document.createElement('div');
      row.className = 'bar-row';
      const label = document.createElement('span');
      label.className = 'bar-label';
      label.textContent = UI.CATEGORY_LABELS[key];
      const track = document.createElement('span');
      track.className = 'bar-track';
      track.setAttribute('role', 'img');
      track.setAttribute('aria-label', UI.CATEGORY_LABELS[key] + ': ' + count + ' (' + percent + '%)');
      const fill = document.createElement('span');
      fill.className = 'bar-fill bar-' + key;
      fill.style.width = percent + '%';
      track.append(fill);
      const value = document.createElement('span');
      value.className = 'bar-value';
      value.textContent = count;
      row.append(label, track, value);
      return row;
    }));

    // Status chips: Open 4 · Planned 1 · Done 1 · Hidden 0
    const summary = document.getElementById('status-summary');
    summary.replaceChildren(...Object.keys(STATUSES).map((key) => {
      const chip = document.createElement('span');
      chip.className = 'status-chip';
      const count = document.createElement('strong');
      count.textContent = stats.byStatus[key] || 0;
      chip.append(document.createTextNode(STATUSES[key]), count);
      return chip;
    }));

    // Most used topic tags (General / Other)
    const tagSummary = document.getElementById('tag-summary');
    const tagEntries = Object.entries(stats.byTag || {});
    if (!tagEntries.length) {
      const none = document.createElement('span');
      none.className = 'text-body-secondary small';
      none.textContent = 'No tagged suggestions in this view.';
      tagSummary.replaceChildren(none);
    } else {
      tagSummary.replaceChildren(...tagEntries.slice(0, 6).map(([tag, count]) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'status-chip tag-filter-chip';
        chip.title = 'Show only ' + (UI.TAG_LABELS[tag] || tag);
        const n = document.createElement('strong');
        n.textContent = count;
        chip.append(document.createTextNode(UI.TAG_LABELS[tag] || tag), n);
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
      const li = document.createElement('li');
      li.className = 'text-body-secondary list-unstyled';
      li.textContent = 'Nothing yet in this period.';
      top.replaceChildren(li);
    } else {
      top.replaceChildren(...stats.top.map((s) => {
        const li = document.createElement('li');
        const votes = document.createElement('span');
        votes.className = 'badge rounded-pill text-bg-secondary me-2';
        votes.textContent = s.upvotes;
        li.append(votes, document.createTextNode(s.message));
        return li;
      }));
    }
  }

  function renderRows(items) {
    tableEmpty.hidden = items.length > 0;
    rows.replaceChildren(...items.map((s) => {
      const tr = document.createElement('tr');
      if (s.status === 'hidden') tr.className = 'row-hidden';

      const when = document.createElement('td');
      when.className = 'text-nowrap small';
      when.textContent = formatWhen(s.created_at);

      const cat = document.createElement('td');
      cat.className = 'small';
      cat.textContent = UI.CATEGORY_LABELS[s.category] || s.category;
      if (s.module_code) {
        const mod = document.createElement('span');
        mod.className = 'd-block text-body-secondary';
        mod.textContent = s.module_code;
        cat.append(mod);
      }

      const msg = document.createElement('td');
      msg.className = 'admin-message';
      msg.textContent = s.message;
      if (Array.isArray(s.tags) && s.tags.length) {
        const tagLine = document.createElement('span');
        tagLine.className = 'd-flex flex-wrap gap-1 mt-1';
        s.tags.forEach((t) => {
          const badge = document.createElement('span');
          badge.className = 'tag-badge';
          badge.textContent = UI.TAG_LABELS[t] || t;
          tagLine.append(badge);
        });
        msg.append(tagLine);
      }

      const votes = document.createElement('td');
      votes.className = 'text-end';
      votes.textContent = s.upvotes;

      const statusCell = document.createElement('td');
      const select = document.createElement('select');
      select.className = 'form-select form-select-sm status-select';
      select.setAttribute('aria-label', 'Status');
      Object.entries(STATUSES).forEach(([value, label]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        option.selected = value === (s.status || 'open');
        select.append(option);
      });
      select.addEventListener('change', () => changeStatus(s, select));
      statusCell.append(select);

      const actions = document.createElement('td');
      actions.className = 'text-end';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-sm btn-outline-danger';
      del.textContent = 'Delete';
      del.setAttribute('aria-label', 'Delete suggestion');
      del.addEventListener('click', () => askDelete(s));
      actions.append(del);

      tr.append(when, cat, msg, votes, statusCell, actions);
      return tr;
    }));
  }

  async function changeStatus(s, select) {
    const previous = s.status || 'open';
    select.disabled = true;
    try {
      const result = await request(STATUS_API, { method: 'POST', body: JSON.stringify({ id: s.id, status: select.value }) });
      s.status = result.status;
      UI.showToast(result.status === 'hidden' ? 'Hidden from the public Wishlist.' : 'Status changed to ' + STATUSES[result.status] + '.');
      loadDashboard(); // refresh the totals
    } catch (err) {
      select.value = previous;
      handleError(err);
    } finally {
      select.disabled = false;
    }
  }

  function askDelete(s) {
    pendingDelete = s;
    deleteQuote.textContent = s.message;
    bootstrap.Modal.getOrCreateInstance(deleteModalEl).show();
  }

  confirmDelete.addEventListener('click', async () => {
    if (!pendingDelete) return;
    confirmDelete.disabled = true;
    try {
      await request(API + '?action=delete', { method: 'POST', body: JSON.stringify({ id: pendingDelete.id }) });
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

  // ----- Start: logged in already? -----
  dateTo.max = ukToday();
  dateFrom.max = ukToday();
  request(API + '?action=session')
    .then((data) => showDashboard(data.loggedIn))
    .catch(() => showDashboard(false));
})();
