<?php
/**
 * api/suggestions.php
 *   GET  ?category=lecture|lab|revision  &sort=top|new   → 200 [suggestions]
 *   POST {category, module_code?, message}               → 201 suggestion
 */

declare(strict_types=1);

require __DIR__ . '/../lib/response.php';
require __DIR__ . '/../lib/storage.php';

const MSG_MIN = 10;
const MSG_MAX = 500;
const MODULE_PATTERN = '/^[A-Z]{3}_\d_[A-Z]{2,5}$/';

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
    $category = isset($_GET['category']) ? trim((string)$_GET['category']) : '';
    $sort     = isset($_GET['sort']) ? trim((string)$_GET['sort']) : 'new';

    if ($category !== '' && $category !== 'all' && !in_array($category, CATEGORIES, true)) {
        json_error('Unknown category', 400);
    }
    if (!in_array($sort, ['top', 'new'], true)) {
        json_error('Unknown sort order', 400);
    }

    $items = read_all();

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
    $body = read_json_body();

    // category — required, must be one of the allowed values
    if (!isset($body['category']) || empty($body['category'])) {
        json_error('category is required', 400);
    }
    $category = (string)$body['category'];
    if (!in_array($category, CATEGORIES, true)) {
        json_error('category must be lecture, lab or revision', 400);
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

    // module_code — optional, uppercased, must match pattern
    $module = null;
    if (isset($body['module_code']) && !empty(trim((string)$body['module_code']))) {
        $module = strtoupper(trim((string)$body['module_code']));
        if (!preg_match(MODULE_PATTERN, $module)) {
            json_error('module_code must look like CSI_5_WET', 400);
        }
    }

    $new = [
        'id'          => uniqid('s_'),     // set by the server only
        'category'    => $category,
        'module_code' => $module,
        'message'     => $message,
        'upvotes'     => 0,
        'created_at'  => gmdate('c'),
        'status'      => 'open',
    ];

    update_locked(function (array &$store) use ($new) {
        array_unshift($store['suggestions'], $new);
    });

    json_ok($new, 201);
}
