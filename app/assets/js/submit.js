/**
 * assets/js/submit.js — submission form behaviour. (M1)
 * Validates with Validate (validate.js), posts with Api (api.js),
 * then shows the new suggestion without reloading the page.
 */
(function () {
  'use strict';

  const form = document.getElementById('suggestion-form');
  if (!form) return;

  const submitBtn = form.querySelector('button[type="submit"]');
  const preview = document.getElementById('latest-submission');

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

    submitBtn.disabled = true;
    submitBtn.textContent = 'Sending…';

    try {
      const created = await Api.createSuggestion(values);
      form.reset();
      Validate.clearErrors(form);
      Validate.updateCounter(form);
      Validate.updateTagState(form); // hide the tags again
      UI.showToast('Suggestion submitted. Thank you!');

      if (preview) {
        preview.replaceChildren(UI.buildCard(created, { withVote: false }));
        preview.closest('section').hidden = false;
      }
    } catch (err) {
      UI.showError(err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit suggestion';
    }
  });
})();
