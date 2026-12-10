/**
 * assets/js/validate.js — client-side validation rules. (M3)
 * The same rules are checked again on the server (api/suggestions.php).
 *
 *   Validate.readForm(form)        → { category, audience, module_code, message, tags, website, anonymous }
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
    CATEGORIES: ['lecture', 'lab', 'revision', 'assessment', 'online', 'timetable', 'support', 'general'],
    AUDIENCES: ['module', 'course', 'it', 'library', 'support', 'estates', 'union', 'everyone'],
    TAG_CATEGORY: 'general', // topic tags are only for General / Other
    MAX_TAGS: 3,
    MODULE_PATTERN: /^[A-Z]{3}_\d_[A-Z]{2,5}$/,
  };

  function readForm(form) {
    return {
      category: form.elements.category.value.trim(),
      audience: form.elements.audience.value.trim(),
      module_code: form.elements.module_code.value.trim().toUpperCase(),
      message: form.elements.message.value.trim(),
      tags: chosenTags(form),
      website: form.elements.website ? form.elements.website.value : '',
      anonymous: form.elements.anonymous ? form.elements.anonymous.checked : false,
    };
  }

  // Ticked tag boxes, but only when General / Other is the category
  function chosenTags(form) {
    if (form.elements.category.value !== RULES.TAG_CATEGORY) return [];
    return [...form.querySelectorAll('input[name="tags"]:checked')].map((box) => box.value);
  }

  function validateField(name, value) {
    switch (name) {
      case 'category':
        if (!value) return 'Please choose a category.';
        if (!RULES.CATEGORIES.includes(value)) return 'Please choose a category from the list.';
        return '';

      case 'audience':
        if (!value) return 'Please choose who this is for.';
        if (!RULES.AUDIENCES.includes(value)) return 'Please choose who this is for from the list.';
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

      case 'tags':
        if (value.length > RULES.MAX_TAGS) return 'Choose at most ' + RULES.MAX_TAGS + ' topics.';
        return '';

      default:
        return '';
    }
  }

  function validateAll(values) {
    const errors = {};
    for (const name of ['category', 'audience', 'module_code', 'message', 'tags']) {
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
    ['category', 'audience', 'module_code', 'message'].forEach((name) => {
      setFieldState(form, name, errors[name] || '');
    });
    const tagsError = document.getElementById('tags-error');
    if (tagsError) tagsError.textContent = errors.tags || '';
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

  // ----- Topic tags (General / Other) -----

  // Build the tag chips from UI.TAG_GROUPS: one checkbox + label per tag, grouped.
  function buildTagChips(form) {
    const holder = document.getElementById('tag-groups');
    if (!holder || holder.childElementCount) return;
    UI.TAG_GROUPS.forEach((group, gi) => {
      const wrap = document.createElement('div');
      wrap.className = 'tag-group';
      const title = document.createElement('p');
      title.className = 'tag-group-title';
      title.id = 'tag-group-' + gi;
      title.textContent = group.name;
      const list = document.createElement('div');
      list.className = 'd-flex flex-wrap gap-2';
      list.setAttribute('role', 'group');
      list.setAttribute('aria-labelledby', title.id);
      Object.entries(group.tags).forEach(([value, label]) => {
        const id = 'tag-' + value;
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.className = 'btn-check';
        box.name = 'tags';
        box.id = id;
        box.value = value;
        box.autocomplete = 'off';
        const chip = document.createElement('label');
        chip.className = 'btn btn-sm btn-outline-secondary rounded-pill tag-chip';
        chip.htmlFor = id;
        chip.textContent = label;
        list.append(box, chip);
      });
      wrap.append(title, list);
      holder.append(wrap);
    });
    holder.addEventListener('change', () => updateTagState(form));
  }

  // Show the tags only for General / Other; at 3 ticks, grey out the rest.
  function updateTagState(form) {
    const field = document.getElementById('tag-field');
    if (!field) return;
    const isGeneral = form.elements.category.value === RULES.TAG_CATEGORY;
    field.hidden = !isGeneral;
    const boxes = [...form.querySelectorAll('input[name="tags"]')];
    if (!isGeneral) boxes.forEach((box) => { box.checked = false; });
    const ticked = boxes.filter((box) => box.checked).length;
    boxes.forEach((box) => { box.disabled = !box.checked && ticked >= RULES.MAX_TAGS; });
    document.getElementById('tag-count').textContent =
      ticked + ' of ' + RULES.MAX_TAGS + ' chosen' + (ticked >= RULES.MAX_TAGS ? ' (maximum reached)' : '');
    document.getElementById('tags-error').textContent = '';
  }

  function attachLive(form) {
    buildTagChips(form);
    updateTagState(form);
    const message = form.elements.message;
    const module = form.elements.module_code;
    const category = form.elements.category;
    const audience = form.elements.audience;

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
      updateTagState(form); // show or hide the topic tags
    });
    audience.addEventListener('change', () => {
      setFieldState(form, 'audience', validateField('audience', audience.value));
    });

    updateCounter(form);
  }

  window.Validate = { RULES, readForm, validateField, validateAll, showErrors, clearErrors, attachLive, updateCounter, updateTagState };
})();
