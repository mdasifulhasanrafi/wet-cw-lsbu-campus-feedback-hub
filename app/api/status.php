<?php
/**
 * api/status.php
 *   POST {id, status}  → 200 {id, status}
 *   status must be pending, open, planned, done or hidden.
 *   pending = waiting for a moderator; open = approved and public; hidden = removed from the public Wishlist.
 *   Approving a post means setting it from pending to open.
 *   Staff only: needs the admin login cookie (401 otherwise).
 *   400 missing/invalid input · 401 not logged in · 403 blocked · 404 unknown id · 500 storage failure
 */

declare(strict_types=1);

require __DIR__ . '/../lib/response.php';
require __DIR__ . '/../lib/storage.php';
require __DIR__ . '/../lib/security.php';

require_method(['POST']);
require_fetch_header();
require_admin();

$body = read_json_body();

if (!isset($body['id']) || !is_string($body['id']) || empty(trim($body['id']))) {
    json_error('id is required', 400);
}
if (!isset($body['status']) || !in_array($body['status'], STATUSES, true)) {
    json_error('status must be pending, open, planned, done or hidden', 400);
}
$id = trim($body['id']);
$status = $body['status'];

try {
    // Change the status inside the exclusive lock, like an upvote.
    $result = update_locked(function (array &$store) use ($id, $status) {
        foreach ($store['suggestions'] as &$s) {
            if ($s['id'] === $id) {
                $s['status'] = $status;
                if ($status === 'open') {
                    $s['reports'] = 0; // approving after review clears the reports
                    $s['reporters'] = [];
                }
                return ['id' => $s['id'], 'status' => $s['status']];
            }
        }
        return null;
    });
} catch (StorageException | JsonException $e) {
    error_log('[status] ' . $e->getMessage());
    json_error('Could not save the status. Please try again.', 500);
}

if ($result === null) {
    json_error('Suggestion not found', 404);
}

json_ok($result);
