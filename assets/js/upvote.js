/**
 * assets/js/upvote.js — +1 upvote logic. (M1)
 * Remembers voted IDs in localStorage so a student can't vote twice
 * from the same browser. wishlist.js calls Upvote.attach(button, suggestion).
 */
(function () {
  'use strict';

  const KEY = 'feedbackbox.voted';

  function loadVoted() {
    try {
      const raw = localStorage.getItem(KEY);
      const list = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(list) ? list : []);
    } catch (e) {
      return new Set();   // storage blocked or corrupt — just allow voting
    }
  }

  function saveVoted(set) {
    try {
      localStorage.setItem(KEY, JSON.stringify([...set]));
    } catch (e) {
      /* ignore: private mode etc. */
    }
  }

  const voted = loadVoted();

  function hasVoted(id) {
    return voted.has(id);
  }

  function lock(button) {
    button.disabled = true;
    button.setAttribute('aria-pressed', 'true');
    button.querySelector('.upvote-label').textContent = 'Voted';
  }

  /**
   * Wire up one upvote button.
   * Expects inside the button: <span class="upvote-label"> and
   * somewhere in the card: an element with [data-upvote-count].
   */
  function attach(button, suggestion) {
    const card = button.closest('.suggestion-card');
    const countEl = card.querySelector('[data-upvote-count]');

    if (hasVoted(suggestion.id)) {
      lock(button);
      return;
    }

    button.addEventListener('click', async () => {
      button.disabled = true;                       // stop double-clicks straight away
      try {
        const result = await Api.upvote(suggestion.id);
        countEl.textContent = result.upvotes;        // update the DOM, no reload
        voted.add(suggestion.id);
        saveVoted(voted);
        lock(button);
        UI.showToast('Thanks! Your vote has been counted.');
      } catch (err) {
        button.disabled = false;                    // let them try again
        UI.showError(err.message);
      }
    });
  }

  window.Upvote = { attach, hasVoted };
})();
