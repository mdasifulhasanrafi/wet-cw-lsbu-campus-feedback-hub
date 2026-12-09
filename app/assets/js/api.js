/**
 * assets/js/api.js — fetch() wrappers for the two PHP endpoints. (M1)
 * Every function returns the "data" part of {ok, data} or throws an Error
 * whose message is safe to show to the user.
 *
 * Usage from other scripts:
 *   const list = await Api.getSuggestions({ category: 'lab', sort: 'top' });
 *   const created = await Api.createSuggestion({ category, module_code, message });
 *   const { id, upvotes } = await Api.upvote(id);
 *   const { id, status } = await Api.setStatus(id, 'planned');   (staff only)
 */
(function () {
  'use strict';

  const BASE = 'api/';

  async function request(path, options = {}) {
    let response;
    try {
      response = await fetch(BASE + path, {
        // X-Requested-With proves the request came from this site's own JavaScript (blocks CSRF)
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Requested-With': 'fetch' },
        ...options,
      });
    } catch (networkError) {
      throw new Error('Cannot reach the server. Check your connection and try again.');
    }

    let body;
    try {
      body = await response.json();
    } catch (parseError) {
      throw new Error('The server sent an unexpected response (HTTP ' + response.status + ').');
    }

    if (!response.ok || !body.ok) {
      const err = new Error(decodeEntities(body.error) || 'Request failed (HTTP ' + response.status + ').');
      err.status = response.status;
      throw err;
    }
    return body.data;
  }

  // Server escapes error text with htmlspecialchars; turn &quot; etc. back into
  // characters so they display correctly via textContent.
  function decodeEntities(text) {
    if (!text) return '';
    const doc = new DOMParser().parseFromString(text, 'text/html');
    return doc.documentElement.textContent;
  }

  function getSuggestions({ category = 'all', sort = 'new' } = {}) {
    const params = new URLSearchParams({ sort });
    if (category && category !== 'all') params.set('category', category);
    return request('suggestions.php?' + params.toString(), { method: 'GET' });
  }

  function createSuggestion({ category, module_code, message, tags, website }) {
    return request('suggestions.php', {
      method: 'POST',
      // website is the hidden bot-trap field: always empty for real people
      body: JSON.stringify({ category, module_code: module_code || null, message, tags: tags || [], website: website || '' }),
    });
  }

  function upvote(id) {
    return request('upvote.php', {
      method: 'POST',
      body: JSON.stringify({ id }),
    });
  }

  function setStatus(id, status) {
    return request('status.php', {
      method: 'POST',
      body: JSON.stringify({ id, status }),
    });
  }

  window.Api = { getSuggestions, createSuggestion, upvote, setStatus };
})();
