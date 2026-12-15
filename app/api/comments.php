<?php
/**
 * api/comments.php — comments under a suggestion.
 *   GET  ?id=<suggestion id>              → 200 [approved comments, oldest first]
 *   POST {id, message, anonymous?}        → 201 {comment, pending}
 *        Students' comments wait for a moderator (pending: true).
 *        Signed-in course reps, lecturers and staff appear at once with their role.
 *   Only approved (public) suggestions can be read or commented on (404 otherwise).
 *   Needs the class code or a sign-in (401, code "class_code").
 *   400 bad input · 422 blocked words · 429 too many · 500 storage failure
 */

declare(strict_types=1);

require __DIR__ . '/../lib/response.php';
require __DIR__ . '/../lib/storage.php';
require __DIR__ . '/../lib/security.php';

const COMMENT_MIN = 2;
const COMMENT_MAX = 300;
const MAX_COMMENTS = 200;        // per suggestion, so one post can't fill the data file
const COMMENT_LIMIT = 10;        // comments per connection...
const COMMENT_WINDOW = 10 * 60;  // ...per 10 minutes

$method = require_method(['GET', 'POST']);

try {
    if ($method === 'GET') {
        $id = isset($_GET['id']) && is_string($_GET['id']) ? trim($_GET['id']) : '';
        if ($id === '') {
            json_error('id is required', 400);
        }
        foreach (read_all() as $s) {
            if ($s['id'] === $id && is_public($s)) {
                $visible = array_values(array_filter($s['comments'], fn($c) => $c['status'] === 'visible'));
                json_ok(array_map(fn($c) => [
                    'id' => $c['id'], 'author' => $c['author'], 'author_name' => $c['author_name'] ?? null, 'message' => $c['message'], 'created_at' => $c['created_at'],
                ], $visible));
            }
        }
        json_error('Suggestion not found', 404);
    }

    // POST: add a comment
    require_fetch_header();
    require_participant();
    if (rate_limited('comment', COMMENT_LIMIT, COMMENT_WINDOW)) {
        header('Retry-After: ' . COMMENT_WINDOW);
        json_error('You have posted a lot of comments. Please wait a few minutes.', 429);
    }

    $body = read_json_body();
    refuse_bots($body);

    if (!isset($body['id']) || !is_string($body['id']) || empty(trim($body['id']))) {
        json_error('id is required', 400);
    }
    $id = trim($body['id']);
    if (!isset($body['message'])) {
        json_error('Comment is required', 400);
    }
    $message = clean_user_text($body['message'], COMMENT_MIN, COMMENT_MAX, 'Comment');

    $author = author_role();
    if (!empty($body['anonymous'])) {
        $author = 'student';
    }

    $comment = [
        'id'         => uniqid('c_'),
        'author'     => $author,
        'author_name' => $author === 'student' ? null : author_name(),
        'message'    => $message,
        'created_at' => gmdate('c'),
        'status'     => $author === 'student' ? 'pending' : 'visible',
    ];

    $result = update_locked(function (array &$store) use ($id, $comment) {
        foreach ($store['suggestions'] as &$s) {
            if ($s['id'] === $id && is_public($s)) {
                if (count($s['comments']) >= MAX_COMMENTS) {
                    return 'full';
                }
                $s['comments'][] = $comment;
                return 'added';
            }
        }
        return null;
    });

    if ($result === null) {
        json_error('Suggestion not found', 404);
    }
    if ($result === 'full') {
        json_error('This suggestion has reached the comment limit.', 409);
    }

    record_hit('comment', COMMENT_WINDOW);
    json_ok([
        'comment' => ['id' => $comment['id'], 'author' => $comment['author'], 'author_name' => $comment['author_name'], 'message' => $comment['message'], 'created_at' => $comment['created_at']],
        'pending' => $comment['status'] === 'pending',
    ], 201);
} catch (StorageException | JsonException $e) {
    error_log('[comments] ' . $e->getMessage());
    json_error('Could not access the comments. Please try again.', 500);
}
