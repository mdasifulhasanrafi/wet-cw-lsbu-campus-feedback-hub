/**
 * assets/js/wishlist.js — Topic Wishlist page: load, filter, sort, render. (M3)
 * Filtering and sorting ask the server again with fetch(), so there's no page reload.
 */
(function () {
  'use strict';

  const grid = document.getElementById('wishlist-grid');
  if (!grid) return;

  const filterGroup = document.getElementById('category-filters');
  const sortSelect = document.getElementById('sort-select');
  const statusEl = document.getElementById('results-status');
  const emptyState = document.getElementById('empty-state');

  const state = { category: 'all', sort: 'new' };
  let requestId = 0;   // ignore slow responses that arrive after a newer request

  function render(items) {
    const cards = items.map((s) => {
      const col = UI.buildCard(s);
      Upvote.attach(col.querySelector('.upvote-btn'), s);
      return col;
    });
    grid.replaceChildren(...cards);
    emptyState.hidden = items.length > 0;

    const label = state.category === 'all' ? 'all categories' : UI.CATEGORY_LABELS[state.category];
    statusEl.textContent = 'Showing ' + items.length + ' suggestion' + (items.length === 1 ? '' : 's') + ' in ' + label + '.';
  }

  async function load() {
    const thisRequest = ++requestId;
    grid.setAttribute('aria-busy', 'true');
    statusEl.textContent = 'Loading suggestions…';
    try {
      const items = await Api.getSuggestions(state);
      if (thisRequest !== requestId) return;
      render(items);
    } catch (err) {
      if (thisRequest !== requestId) return;
      statusEl.textContent = 'Suggestions could not be loaded.';
      UI.showError(err.message);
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

  load();
})();
