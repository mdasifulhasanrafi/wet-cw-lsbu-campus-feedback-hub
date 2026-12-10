<?php
/**
 * api/upvote.php — +1 upvote (and −1 downvote)
 *   POST {id}                     → 200 {id, upvotes, downvotes, my_vote}   (+1 upvote, as in the brief)
 *   POST {id, direction: "down"}  → 200 {id, upvotes, downvotes, my_vote}   (−1 downvote)
 *
 *   Only class members (class code) and signed-in roles can vote (401, code "class_code").
 *   One vote per suggestion per voter, checked on the server (409 if already voted),
 *   so clearing the browser doesn't give a second vote.
 *   400 missing id or bad direction · 404 unknown, hidden or not yet approved · 429 too many · 500 storage failure
 */

declare(strict_types=1);

require __DIR__ . '/../lib/response.php';
require __DIR__ . '/../lib/storage.php';
require __DIR__ . '/../lib/security.php';

const VOTE_LIMIT = 30;          // votes per voter...
const VOTE_WINDOW = 60 * 60;    // ...per hour. Counted per voter, not per connection, because a
                                // whole class on campus Wi-Fi can share one connection.

require_method(['POST']);
require_fetch_header();
$voter = require_participant();
$voterHash = voter_hash($voter);

if (rate_limited('vote', VOTE_LIMIT, VOTE_WINDOW, $voterHash)) {
    header('Retry-After: ' . VOTE_WINDOW);
    json_error('You have voted a lot in the last hour. Please try again later.', 429);
}

$body = read_json_body();

if (!isset($body['id']) || empty($body['id']) || !is_string($body['id'])) {
    json_error('id is required', 400);
}
$id = trim($body['id']);

$direction = $body['direction'] ?? 'up';
if (!in_array($direction, ['up', 'down'], true)) {
    json_error('direction must be up or down', 400);
}
$field = $direction === 'up' ? 'upvotes' : 'downvotes';

try {
    // The +1 happens INSIDE the exclusive lock, so simultaneous votes all count.
    $result = update_locked(function (array &$store) use ($id, $field, $direction, $voterHash) {
        foreach ($store['suggestions'] as &$s) {
            if ($s['id'] === $id && is_public($s)) {   // no votes on hidden or unapproved posts
                if (isset($s['voters'][$voterHash])) {
                    return 'already';
                }
                $s[$field] = (int)$s[$field] + 1;
                $s['voters'][$voterHash] = ['d' => $direction, 't' => time()];
                return ['id' => $s['id'], 'upvotes' => $s['upvotes'], 'downvotes' => $s['downvotes'], 'my_vote' => $direction];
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
if ($result === 'already') {
    json_error('You have already voted on this suggestion.', 409, 'already_voted');
}

record_hit('vote', VOTE_WINDOW, $voterHash);
json_ok($result);
