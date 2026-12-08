/**
 * assets/js/validate.js — client-side validation rules. (M3)
 * The same rules are checked again on the server (api/suggestions.php).
 *
 *   Validate.readForm(form)        → { category, module_code, message }
 *   Validate.validateAll(values)   → { fieldName: 'error text', ... }  (empty = valid)
 *   Validate.showErrors(form, errs)
 *   Validate.clearErrors(form)
 *   Validate.attachLive(form)      live counter + per-field checks
 *   Validate.updateCounter(form)
 */
(function () {
  'use strict';

  const RULES = {
    MSG_MIN: 10,
    MSG_MAX: 500,
    CATEGORIES: ['lecture', 'lab', 'revision'],
    MODULE_PATTERN: /^[A-Z]{3}_\d_[A-Z]{2,5}$/,
  };

  function readForm(form) {
    return {
      category: form.elements.category.value.trim(),
      module_code: form.elements.module_code.value.trim().toUpperCase(),
      message: form.elements.message.value.trim(),
      website: form.elements.website ? form.elements.website.value : '',
    };
  }

  function validateField(name, value) {
    switch (name) {
      case 'category':
        if (!value) return 'Please choose a category.';
        if (!RULES.CATEGORIES.includes(value)) return 'Please choose a category from the list.';
        return '';

      case 'module_code':
        if (!value) return '';                              // optional
        if (!RULES.MODULE_PATTERN.test(value)) return 'Module code must look like CSI_5_WET.';
        return '';

      case 'message':
        if (!value) return 'Please write your suggestion.';
        if (value.length < RULES.MSG_MIN) {
          const need = RULES.MSG_MIN - value.length;
          return 'Too short: add at least ' + need + ' more character' + (need === 1 ? '' : 's') + '.';
        }
        if (value.length > RULES.MSG_MAX) return 'Too long: maximum ' + RULES.MSG_MAX + ' characters.';
        return '';

      default:
        return '';
    }
  }

  function validateAll(values) {
    const errors = {};
    for (const name of ['category', 'module_code', 'message']) {
      const msg = validateField(name, values[name]);
      if (msg) errors[name] = msg;
    }
    return errors;
  }

  function setFieldState(form, name, message) {
    const field = form.elements[name];
    const feedback = document.getElementById(name + '-error');
    if (!field) return;
    if (message) {
      field.classList.add('is-invalid');
      field.classList.remove('is-valid');
      field.setAttribute('aria-invalid', 'true');
      if (feedback) feedback.textContent = message;
    } else {
      field.classList.remove('is-invalid');
      field.removeAttribute('aria-invalid');
      if (feedback) feedback.textContent = '';
      // Only show green tick when the field actually has a value
      if (field.value.trim()) field.classList.add('is-valid');
      else field.classList.remove('is-valid');
    }
  }

  function showErrors(form, errors) {
    ['category', 'module_code', 'message'].forEach((name) => {
      setFieldState(form, name, errors[name] || '');
    });
  }

  function clearErrors(form) {
    form.querySelectorAll('.is-invalid, .is-valid').forEach((el) => {
      el.classList.remove('is-invalid', 'is-valid');
      el.removeAttribute('aria-invalid');
    });
    form.querySelectorAll('.invalid-feedback').forEach((el) => { el.textContent = ''; });
  }

  function updateCounter(form) {
    const counter = document.getElementById('message-counter');
    if (!counter) return;
    const len = form.elements.message.value.trim().length;
    counter.textContent = len + ' / ' + RULES.MSG_MAX + ' characters (minimum ' + RULES.MSG_MIN + ')';
    counter.classList.toggle('counter-invalid', len > 0 && (len < RULES.MSG_MIN || len > RULES.MSG_MAX));
  }

  function attachLive(form) {
    const message = form.elements.message;
    const module = form.elements.module_code;
    const category = form.elements.category;

    // Live character counter on every keystroke
    message.addEventListener('input', () => {
      updateCounter(form);
      // Once a field has been flagged, re-check it as the user fixes it
      if (message.classList.contains('is-invalid')) {
        setFieldState(form, 'message', validateField('message', message.value.trim()));
      }
    });

    // Auto-uppercase the module code as it's typed
    module.addEventListener('input', () => {
      const pos = module.selectionStart;
      module.value = module.value.toUpperCase();
      module.setSelectionRange(pos, pos);
    });

    // Check each field when the user leaves it — but NOT when they're moving to
    // the submit button: showing an error there shifts the layout and the click
    // would miss the button. The submit handler validates everything anyway.
    const goingToSubmit = (event) =>
      event.relatedTarget && event.relatedTarget.type === 'submit';

    message.addEventListener('blur', (event) => {
      if (goingToSubmit(event)) return;
      if (message.value.trim()) setFieldState(form, 'message', validateField('message', message.value.trim()));
    });
    module.addEventListener('blur', (event) => {
      if (goingToSubmit(event)) return;
      setFieldState(form, 'module_code', validateField('module_code', module.value.trim().toUpperCase()));
    });
    category.addEventListener('change', () => {
      setFieldState(form, 'category', validateField('category', category.value));
    });

    updateCounter(form);
  }

  window.Validate = { RULES, readForm, validateField, validateAll, showErrors, clearErrors, attachLive, updateCounter };
})();
