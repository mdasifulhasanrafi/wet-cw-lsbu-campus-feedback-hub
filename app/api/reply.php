<?php
/**
 * api/reply.php — the official reply shown under a suggestion ("Reply from Lecturer").
 *   POST {id, text}          → 200 {id, reply}        set or replace the reply
 *   POST {id, remove: true}  → 200 {id, reply: null}  take it down
 *   Lecturers and staff only (401 otherwise). One official reply per suggestion.
 *   400 bad input · 404 unknown id · 422 blocked words · 500 storage failure
 */

declare(strict_types=1);

require __DIR__ . '/../lib/response.php';
require __DIR__ . '/../lib/storage.php';
require __DIR__ . '/../lib/security.php';

const REPLY_MIN = 2;
const REPLY_MAX = 500;

require_method(['POST']);
require_fetch_header();
$role = require_role(['lecturer', 'staff']);

$body = read_json_body();

if (!isset($body['id']) || !is_string($body['id']) || empty(trim($body['id']))) {
    json_error('id is required', 400);
}
$id = trim($body['id']);

$reply = null;
if (empty($body['remove'])) {
    if (!isset($body['text'])) {
        json_error('Reply is required', 400);
    }
    $reply = [
        'text' => clean_user_text($body['text'], REPLY_MIN, REPLY_MAX, 'Reply'),
        'role' => $role,
        'name' => author_name(),   // who wrote it, from their account
        'at'   => gmdate('c'),
    ];
}

try {
    $result = update_locked(function (array &$store) use ($id, $reply) {
        foreach ($store['suggestions'] as &$s) {
            if ($s['id'] === $id) {
                $s['reply'] = $reply;
                return ['id' => $s['id'], 'reply' => $s['reply']];
            }
        }
        return null;
    });
} catch (StorageException | JsonException $e) {
    error_log('[reply] ' . $e->getMessage());
    json_error('Could not save the reply. Please try again.', 500);
}

if ($result === null) {
    json_error('Suggestion not found', 404);
}

json_ok($result);
