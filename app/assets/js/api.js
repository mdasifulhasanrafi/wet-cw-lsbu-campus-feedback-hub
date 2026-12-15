/**
 * assets/js/api.js — fetch() wrappers for the PHP endpoints. (M1)
 * Every function returns the "data" part of {ok, data} or throws an Error
 * whose message is safe to show to the user.
 *
 * Usage from other scripts:
 *   const list = await Api.getSuggestions({ category: 'lab', audience: 'it', sort: 'top' });
 *   const created = await Api.createSuggestion({ category, audience, module_code, message });
 *   const { upvotes, downvotes } = await Api.vote(id, 'up');      // or 'down'
 *   await Api.report(id, 'spam');
 *   const comments = await Api.getComments(id);
 *   const { comment, pending } = await Api.addComment(id, message);
 *   const { reply } = await Api.reply(id, text);                  (lecturers and staff)
 *   const { role } = await Api.session();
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
        credentials: 'same-origin',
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
      err.code = body.code || null;   // e.g. "class_code" when the class code is needed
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

  function post(path, data) {
    return request(path, { method: 'POST', body: JSON.stringify(data) });
  }

  function getSuggestions({ category = 'all', audience = 'all', sort = 'new' } = {}) {
    const params = new URLSearchParams({ sort });
    if (category && category !== 'all') params.set('category', category);
    if (audience && audience !== 'all') params.set('audience', audience);
    return request('suggestions.php?' + params.toString(), { method: 'GET' });
  }

  /** Status, votes and reply for the visitor's own suggestions (ids saved on this device). */
  function mySuggestions(ids) {
    return request('suggestions.php?mine=' + encodeURIComponent(ids.join(',')), { method: 'GET' });
  }

  function createSuggestion({ category, audience, module_code, message, tags, website, anonymous }) {
    // website is the hidden bot-trap field: always empty for real people
    return post('suggestions.php', {
      category, audience, module_code: module_code || null, message, tags: tags || [], website: website || '', anonymous: !!anonymous,
    });
  }

  function vote(id, direction) {
    return post('upvote.php', { id, direction: direction === 'down' ? 'down' : 'up' });
  }

  function upvote(id) {
    return vote(id, 'up');
  }

  function report(id, reason) {
    return post('report.php', { id, reason });
  }

  function getComments(id) {
    return request('comments.php?id=' + encodeURIComponent(id), { method: 'GET' });
  }

  function addComment(id, message, { website, anonymous } = {}) {
    return post('comments.php', { id, message, website: website || '', anonymous: !!anonymous });
  }

  function reply(id, text) {
    return post('reply.php', { id, text });
  }

  function removeReply(id) {
    return post('reply.php', { id, remove: true });
  }

  function session() {
    return request('admin.php?action=session', { method: 'GET' });
  }

  function setStatus(id, status) {
    return post('status.php', { id, status });
  }

  window.Api = { getSuggestions, mySuggestions, createSuggestion, vote, upvote, report, getComments, addComment, reply, removeReply, session, setStatus };
})();
