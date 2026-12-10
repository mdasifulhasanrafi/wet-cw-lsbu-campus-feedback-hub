/**
 * assets/js/upvote.js — +1 Upvote and −1 Downvote. (M1)
 * One vote per suggestion per person. The server checks this against an anonymous voter ID
 * (given when the class code is entered) and tells us how we voted (my_vote), so the
 * buttons stay locked even after clearing the browser. localStorage is only a quick hint.
 * After voting, both buttons lock and the chosen one says "Voted".
 * wishlist.js calls Upvote.attach(card, suggestion).
 */
(function () {
  'use strict';

  const KEY = 'feedbackbox.votes';     // { id: 'up' | 'down' }
  const OLD_KEY = 'feedbackbox.voted'; // older version: a list of upvoted ids

  function loadVotes() {
    const votes = {};
    try {
      const old = JSON.parse(localStorage.getItem(OLD_KEY) || '[]');
      if (Array.isArray(old)) old.forEach((id) => { votes[id] = 'up'; });
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
        Object.entries(saved).forEach(([id, dir]) => {
          if (dir === 'up' || dir === 'down') votes[id] = dir;
        });
      }
    } catch (e) {
      /* storage blocked or corrupt — just allow voting */
    }
    return votes;
  }

  function saveVotes() {
    try {
      localStorage.setItem(KEY, JSON.stringify(votes));
    } catch (e) {
      /* ignore: private mode etc. */
    }
  }

  const votes = loadVotes();

  function lock(card, direction) {
    card.querySelectorAll('[data-vote]').forEach((button) => {
      button.disabled = true;
      const chosen = button.dataset.vote === direction;
      button.setAttribute('aria-pressed', String(chosen));
      button.classList.toggle('is-chosen', chosen);
      if (chosen) button.querySelector('.vote-label').textContent = 'Voted';
    });
  }

  /** Wire up the vote buttons inside one card. */
  function attach(card, suggestion) {
    const buttons = card.querySelectorAll('[data-vote]');
    if (!buttons.length) return;

    const already = suggestion.my_vote || votes[suggestion.id];
    if (already) {
      lock(card, already);
      return;
    }

    buttons.forEach((button) => {
      button.addEventListener('click', async () => {
        const direction = button.dataset.vote;
        if (!(await Join.ensure())) return;              // class code needed to vote
        buttons.forEach((b) => { b.disabled = true; });   // stop double-clicks straight away
        try {
          const result = await Api.vote(suggestion.id, direction);
          // update the DOM, no reload
          card.querySelector('[data-upvote-count]').textContent = result.upvotes;
          card.querySelector('[data-downvote-count]').textContent = result.downvotes;
          suggestion.upvotes = result.upvotes;
          suggestion.downvotes = result.downvotes;
          votes[suggestion.id] = direction;
          saveVotes();
          lock(card, direction);
          UI.showToast(direction === 'up' ? 'Thanks! Your vote has been counted.' : 'Thanks, your downvote has been counted.');
        } catch (err) {
          if (err.code === 'already_voted') {
            lock(card, null);                             // voted before, in another browser
            UI.showToast(err.message);
            return;
          }
          buttons.forEach((b) => { b.disabled = false; });  // let them try again
          if (!Join.handle(err)) UI.showError(err.message);
        }
      });
    });
  }

  window.Upvote = { attach, hasVoted: (id) => Boolean(votes[id]) };
})();