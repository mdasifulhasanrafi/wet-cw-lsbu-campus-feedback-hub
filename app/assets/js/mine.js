/**
 * assets/js/mine.js — "Your suggestions": lets a student follow their own posts. (M2)
 *
 * Students post anonymously, so the server can't know which posts are theirs.
 * Instead, this browser remembers the suggestions it posted (localStorage, this
 * device only), and asks the server for their latest status with fetch():
 * waiting for review, live, planned, done, or not published, plus votes and any
 * official reply. Nothing about the student is sent: only the suggestion ids.
 *
 *   Mine.remember(suggestion)   call after a successful post
 *   Mine.render()               draw the list (runs on page load)
 */
(function () {
  'use strict';

  const KEY = 'fb_my_suggestions';
  const MAX = 20;

  const section = document.getElementById('mine-section');
  const grid = document.getElementById('mine-grid');
  const status = document.getElementById('mine-status');
  const refreshBtn = document.getElementById('mine-refresh');
  const clearBtn = document.getElementById('mine-clear');

  const NOTES = {
    pending: 'Waiting for a moderator. It appears on the Wishlist once approved.',
    open: 'Live on the Wishlist, so everyone can vote on it.',
    planned: 'Staff plan to act on this.',
    done: 'Staff say this has been done.',
    hidden: 'A moderator didn\'t publish this one.',
    missing: 'This is no longer on the board.'
  };

  // localStorage can be missing or blocked (private mode): then the list is simply empty
  function load() {
    try {
      const list = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(list) ? list.filter((s) => s && typeof s.id === 'string') : [];
    } catch (e) {
      return [];
    }
  }

  function save(list) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
    } catch (e) { /* nothing saved, nothing breaks */ }
  }

  /** Keep a copy of what the person posted, newest first. */
  function remember(s) {
    if (!s || !s.id) return;
    const keep = {
      id: s.id, category: s.category, module_code: s.module_code, audience: s.audience,
      author: s.author, author_name: s.author_name, message: s.message, tags: s.tags,
      created_at: s.created_at, status: s.status, upvotes: s.upvotes, downvotes: s.downvotes
    };
    save([keep].concat(load().filter((x) => x.id !== s.id)));
  }

  function draw(list) {
    grid.replaceChildren();
    list.forEach((s) => {
      const col = UI.buildCard(s, { withActions: false });
      col.className = 'col-12 col-md-6'; // two per row: this list sits in a narrower column
      const note = document.createElement('p');
      note.className = 'mine-note small mb-0 mt-2';
      note.textContent = NOTES[s.missing ? 'missing' : s.status] || '';
      col.querySelector('.card-body').append(note);
      grid.append(col);
    });
  }

  async function render() {
    if (!section) return;
    const list = load();
    section.hidden = list.length === 0;
    if (list.length === 0) return;

    draw(list); // show what we saved straight away, then update it
    status.textContent = 'Checking for updates…';
    refreshBtn.disabled = true;
    try {
      const latest = await Api.mySuggestions(list.map((s) => s.id));
      const byId = new Map(latest.map((s) => [s.id, s]));
      const merged = list.map((s) => (byId.has(s.id)
        ? Object.assign({}, s, byId.get(s.id), { missing: false })
        : Object.assign({}, s, { missing: true })));
      save(merged.filter((s) => !s.missing).map((s) => Object.assign({}, s, { reply: undefined })));
      draw(merged);
      const live = merged.filter((s) => !s.missing && s.status !== 'pending' && s.status !== 'hidden').length;
      status.textContent = 'Updated. ' + live + ' of ' + merged.length + ' on the Wishlist.';
    } catch (err) {
      status.textContent = 'Couldn\'t check for updates right now. Showing what you posted.';
    } finally {
      refreshBtn.disabled = false;
    }
  }

  if (refreshBtn) refreshBtn.addEventListener('click', render);
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      save([]);
      grid.replaceChildren();
      section.hidden = true;
      UI.showToast('Your list on this device has been cleared. Your suggestions are still on the board.');
    });
  }

  window.Mine = { remember, render };
  render();
})();
