<?php
/**
 * api/upvote.php
 *   POST {id}  → 200 {id, upvotes}
 *   400 missing id · 404 unknown id · 500 storage failure
 */

declare(strict_types=1);

require __DIR__ . '/../lib/response.php';
require __DIR__ . '/../lib/storage.php';
require __DIR__ . '/../lib/security.php';

const VOTE_LIMIT = 60;          // votes per connection...
const VOTE_WINDOW = 10 * 60;    // ...per 10 minutes (generous: a whole class may share one network)

require_method(['POST']);
require_fetch_header();

if (rate_limited('vote', VOTE_LIMIT, VOTE_WINDOW)) {
    header('Retry-After: ' . VOTE_WINDOW);
    json_error('Too many votes from your connection. Please wait a few minutes.', 429);
}

$body = read_json_body();

if (!isset($body['id']) || empty($body['id']) || !is_string($body['id'])) {
    json_error('id is required', 400);
}
$id = trim($body['id']);

try {
    // The +1 happens INSIDE the exclusive lock, so simultaneous votes all count.
    $result = update_locked(function (array &$store) use ($id) {
        foreach ($store['suggestions'] as &$s) {
            if ($s['id'] === $id && ($s['status'] ?? 'open') !== 'hidden') {
                $s['upvotes'] = (int)$s['upvotes'] + 1;
                return ['id' => $s['id'], 'upvotes' => $s['upvotes']];
            }
        }
        return null;
    });
} catch (StorageException | JsonException $e) {
    error_log('[upvote] ' . $e->getMessage());
    json_error('Could not save your vote. Please try again.', 500);
}

if ($result === null) {
    json_error('Suggestion not found', 404);
}

record_hit('vote', VOTE_WINDOW);
json_ok($result);
