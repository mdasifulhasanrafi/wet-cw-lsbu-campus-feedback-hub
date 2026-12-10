/**
 * assets/js/wishlist.js — Topic Wishlist page: load, filter, sort, search, render. (M3)
 * Category filter, "For" filter and sort ask the server again with fetch(), so there's no page reload.
 * The search box narrows the cards already loaded, as the user types.
 */
(function () {
  'use strict';

  const grid = document.getElementById('wishlist-grid');
  if (!grid) return;

  const filterGroup = document.getElementById('category-filters');
  const sortSelect = document.getElementById('sort-select');
  const audienceSelect = document.getElementById('audience-select');
  const searchInput = document.getElementById('search-input');
  const statusEl = document.getElementById('results-status');
  const emptyState = document.getElementById('empty-state');
  const emptyText = document.getElementById('empty-text');
  const loadAlert = document.getElementById('load-alert');
  const retryBtn = document.getElementById('retry-load');

  const state = { category: 'all', audience: 'all', sort: 'new', search: '' };

  // Fill the "For" filter from the shared list (ui.js)
  Object.entries(UI.AUDIENCE_LABELS).forEach(([value, label]) => {
    audienceSelect.append(Object.assign(document.createElement('option'), { value, textContent: label }));
  });
  let items = [];       // what the server sent for the current category + sort
  let requestId = 0;    // ignore slow responses that arrive after a newer request

  function matchesSearch(s) {
    if (!state.search) return true;
    const tagText = (s.tags || []).map((t) => UI.TAG_LABELS[t] || t).join(' ');
    const replyText = s.reply ? s.reply.text : '';
    const text = (s.message + ' ' + (s.module_code || '') + ' ' + tagText + ' ' + replyText).toLowerCase();
    return text.includes(state.search);
  }

  function render() {
    const shown = items.filter(matchesSearch);
    const cards = shown.map((s) => {
      const col = UI.buildCard(s);
      const card = col.querySelector('.suggestion-card');
      Upvote.attach(card, s);
      Discussion.attach(card, s);
      return col;
    });
    grid.replaceChildren(...cards);

    emptyState.hidden = shown.length > 0;
    emptyText.textContent = state.search
      ? 'No suggestions match "' + searchInput.value.trim() + '".'
      : 'No suggestions here yet.';

    let where = state.category === 'all' ? 'all categories' : UI.CATEGORY_LABELS[state.category];
    if (state.audience !== 'all') where += ', for ' + UI.AUDIENCE_LABELS[state.audience];
    let text = 'Showing ' + shown.length + ' suggestion' + (shown.length === 1 ? '' : 's') + ' in ' + where;
    if (state.search) text += ' matching "' + searchInput.value.trim() + '" (' + items.length + ' in total)';
    statusEl.textContent = text + '.';
  }

  async function load() {
    const thisRequest = ++requestId;
    grid.setAttribute('aria-busy', 'true');
    statusEl.textContent = 'Loading suggestions…';
    loadAlert.hidden = true;
    try {
      const data = await Api.getSuggestions(state);
      if (thisRequest !== requestId) return;
      items = data;
      render();
    } catch (err) {
      if (thisRequest !== requestId) return;
      statusEl.textContent = 'Suggestions could not be loaded.';
      loadAlert.querySelector('.load-alert-text').textContent = err.message;
      loadAlert.hidden = false;           // Bootstrap alert with a Try again button
      retryBtn.focus();
    } finally {
      grid.removeAttribute('aria-busy');
    }
  }

  // Category filter buttons
  filterGroup.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-category]');
    if (!btn || btn.dataset.category === state.category) return;

    filterGroup.querySelectorAll('button').forEach((b) => {
      const active = b === btn;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    state.category = btn.dataset.category;
    load();
  });

  // Sort dropdown
  sortSelect.addEventListener('change', () => {
    state.sort = sortSelect.value;
    load();
  });

  // "For" filter
  audienceSelect.addEventListener('change', () => {
    state.audience = audienceSelect.value;
    load();
  });

  // Search: wait until the user pauses typing (150 ms), then filter the cards
  let searchTimer;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.search = searchInput.value.trim().toLowerCase();
      render();
    }, 150);
  });

  // Try again after a failed load
  retryBtn.addEventListener('click', load);

  load();
})();
