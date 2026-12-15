/**
 * assets/js/submit.js — submission form behaviour. (M1)
 * Validates with Validate (validate.js), posts with Api (api.js),
 * then shows the new suggestion without reloading the page.
 * The new suggestion is also remembered on this device (mine.js), so the
 * student can follow its status later without giving their name.
 *
 * Students post anonymously and their suggestion waits for a moderator.
 * Signed-in course reps, lecturers and staff post with their role, live at once
 * (or tick "Post anonymously" to post as a student).
 */
(function () {
  'use strict';

  const form = document.getElementById('suggestion-form');
  if (!form) return;

  const submitBtn = form.querySelector('button[type="submit"]');
  const preview = document.getElementById('latest-submission');
  const previewTitle = document.getElementById('latest-title');
  const previewNote = document.getElementById('latest-note');
  const postingAs = document.getElementById('posting-as');
  const anonWrap = document.getElementById('anon-wrap');
  const anonBox = form.elements.anonymous;

  let session = { loggedIn: false, role: null, roleLabel: null };

  // "Posting as": tells people whether their name/role shows and whether it is checked first
  function updatePostingAs() {
    const verified = session.loggedIn && session.role && !anonBox.checked;
    postingAs.replaceChildren();
    const strong = document.createElement('strong');
    if (verified) {
      strong.textContent = 'Posting as ' + (session.name || session.roleLabel) + ' (' + session.roleLabel + ', verified).';
      postingAs.append(strong, document.createTextNode(' Your role shows on the card and the suggestion appears straight away.'));
      postingAs.className = 'alert alert-info posting-as mb-4';
    } else {
      strong.textContent = 'Posting anonymously.';
      postingAs.append(strong, document.createTextNode(' We don\'t ask for your name. A moderator checks new suggestions before they appear on the Wishlist.'));
      if (!session.loggedIn) {
        const link = document.createElement('a');
        link.href = 'admin.html';
        link.textContent = 'Sign in';
        postingAs.append(document.createTextNode(' Lecturer or course rep? '), link, document.createTextNode(' to post with your role.'));
      }
      postingAs.className = 'alert alert-light border posting-as mb-4';
    }
  }

  Session.ready.then((info) => {
    session = info;
    anonWrap.hidden = !info.loggedIn;
    updatePostingAs();
  });
  anonBox.addEventListener('change', updatePostingAs);

  // Live checks as the user types / leaves a field
  Validate.attachLive(form);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const values = Validate.readForm(form);
    const errors = Validate.validateAll(values);
    Validate.showErrors(form, errors);

    if (Object.keys(errors).length > 0) {
      // Focus the first invalid field for keyboard and screen-reader users
      const first = form.querySelector('.is-invalid');
      if (first) first.focus();
      return;
    }

    if (!(await Join.ensure())) return;   // class code (or sign-in) needed to post

    submitBtn.disabled = true;
    submitBtn.textContent = 'Sending…';

    try {
      const created = await Api.createSuggestion(values);
      form.reset();
      Validate.clearErrors(form);
      Validate.updateCounter(form);
      Validate.updateTagState(form); // hide the tags again
      updatePostingAs();

      if (window.Mine) {
        Mine.remember(created);   // so the student can follow it under "Your suggestions"
        Mine.render();
      }

      const pending = created.status === 'pending';
      UI.showToast(pending
        ? 'Thanks! Your suggestion will appear once a moderator approves it.'
        : 'Suggestion posted. Thank you!');

      if (preview) {
        preview.replaceChildren(UI.buildCard(created, { withActions: false }));
        previewTitle.textContent = pending ? 'Your submission: waiting for review' : 'Your submission is live';
        previewNote.textContent = pending
          ? 'A moderator checks every anonymous suggestion. Once approved, it appears on the Wishlist for everyone to vote on.'
          : 'It is on the Wishlist now, with your role shown.';
        preview.closest('section').hidden = false;
        previewTitle.focus();
      }
    } catch (err) {
      if (!Join.handle(err)) UI.showError(err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit suggestion';
    }
  });
})();
