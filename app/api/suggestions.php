<?php
/**
 * api/suggestions.php
 *   GET  ?category=<any category key>  &sort=top|new     → 200 [suggestions]
 *   POST {category, module_code?, message, tags?}        → 201 suggestion
 *        tags: up to 3 topic tags, only for category "general" (see lib/categories.php)
 *
 * Hidden suggestions (spam removed by staff) are never listed here.
 * Posting is protected by: a rate limit (429), a hidden bot-trap field (400),
 * an abusive-word filter (422) and a duplicate check (409).
 */

declare(strict_types=1);

require __DIR__ . '/../lib/response.php';
require __DIR__ . '/../lib/storage.php';
require __DIR__ . '/../lib/security.php';

const MSG_MIN = 10;
const MSG_MAX = 500;
const MODULE_PATTERN = '/^[A-Z]{3}_\d_[A-Z]{2,5}$/';
const POST_LIMIT = 10;          // suggestions per connection...
const POST_WINDOW = 10 * 60;    // ...per 10 minutes

$method = require_method(['GET', 'POST']);

try {
    if ($method === 'GET') {
        handle_get();
    } else {
        handle_post();
    }
} catch (StorageException | JsonException $e) {
    error_log('[suggestions] ' . $e->getMessage());
    json_error('Could not access saved suggestions. Please try again.', 500);
}

function handle_get(): void
{
    $category = isset($_GET['category']) && is_string($_GET['category']) ? trim($_GET['category']) : (isset($_GET['category']) ? '?' : '');
    $sort     = isset($_GET['sort']) && is_string($_GET['sort']) ? trim($_GET['sort']) : (isset($_GET['sort']) ? '?' : 'new');

    if ($category !== '' && $category !== 'all' && !in_array($category, CATEGORIES, true)) {
        json_error('Unknown category', 400);
    }
    if (!in_array($sort, ['top', 'new'], true)) {
        json_error('Unknown sort order', 400);
    }

    // Staff-hidden suggestions are not shown to the public
    $items = array_values(array_filter(read_all(), fn($s) => ($s['status'] ?? 'open') !== 'hidden'));

    if ($category !== '' && $category !== 'all') {
        $items = array_values(array_filter($items, fn($s) => ($s['category'] ?? '') === $category));
    }

    usort($items, function ($a, $b) use ($sort) {
        if ($sort === 'top' && $a['upvotes'] !== $b['upvotes']) {
            return $b['upvotes'] <=> $a['upvotes'];
        }
        return strcmp($b['created_at'], $a['created_at']);   // newest first
    });

    json_ok($items);
}

function handle_post(): void
{
    require_fetch_header();

    // Too many suggestions from this connection recently?
    if (rate_limited('post', POST_LIMIT, POST_WINDOW)) {
        header('Retry-After: ' . POST_WINDOW);
        json_error('You have posted a lot of suggestions. Please wait a few minutes and try again.', 429);
    }

    $body = read_json_body();

    // Bot trap: "website" is a hidden field people never see, so only bots fill it in
    if (isset($body['website']) && (!is_string($body['website']) || !empty(trim($body['website'])))) {
        json_error('Your suggestion could not be accepted.', 400);
    }

    // category — required, must be one of the allowed values
    if (!isset($body['category']) || empty($body['category'])) {
        json_error('category is required', 400);
    }
    if (!is_string($body['category'])) {
        json_error('Please choose a category from the list', 400);
    }
    $category = $body['category'];
    if (!in_array($category, CATEGORIES, true)) {
        json_error('Please choose a category from the list', 400);
    }

    // message — required, tags stripped, 10–500 characters
    if (!isset($body['message']) || !is_string($body['message'])) {
        json_error('message is required', 400);
    }
    $message = trim(strip_tags($body['message']));
    $len = text_length($message);
    if ($len < MSG_MIN || $len > MSG_MAX) {
        json_error('message must be between ' . MSG_MIN . ' and ' . MSG_MAX . ' characters', 400);
    }
    if (contains_blocked_words($message)) {
        json_error('Please keep it respectful: your suggestion contains a word that is not allowed.', 422);
    }

    // module_code — optional, uppercased, must match pattern
    $module = null;
    if (isset($body['module_code']) && !is_string($body['module_code'])) {
        json_error('module_code must look like CSI_5_WET', 400);
    }
    if (isset($body['module_code']) && !empty(trim($body['module_code']))) {
        $module = strtoupper(trim($body['module_code']));
        if (!preg_match(MODULE_PATTERN, $module)) {
            json_error('module_code must look like CSI_5_WET', 400);
        }
    }

    // tags: optional topic tags, only for General / Other
    $tags = clean_tags($body['tags'] ?? null, $category);
    if (is_string($tags)) {
        json_error($tags, 400);
    }

    $new = [
        'id'          => uniqid('s_'),     // set by the server only
        'category'    => $category,
        'module_code' => $module,
        'message'     => $message,
        'tags'        => $tags,
        'upvotes'     => 0,
        'created_at'  => gmdate('c'),
        'status'      => 'open',
    ];

    // Inside the lock: refuse an exact repeat of a suggestion that is already on the board
    $key = normalise_message($message);
    $added = update_locked(function (array &$store) use ($new, $key) {
        foreach ($store['suggestions'] as $s) {
            if (($s['status'] ?? 'open') !== 'hidden' && normalise_message($s['message']) === $key) {
                return false;
            }
        }
        array_unshift($store['suggestions'], $new);
        return true;
    });

    if (!$added) {
        json_error('This suggestion is already on the Wishlist. Please upvote it instead.', 409);
    }

    record_hit('post', POST_WINDOW);
    json_ok($new, 201);
}
