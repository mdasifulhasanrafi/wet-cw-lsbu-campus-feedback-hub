<?php
/**
 * api/report.php — a student flags a post for the moderators.
 *   POST {id, reason}  → 200 {id, underReview}
 *   reason: spam | offensive | personal | wrong-place | other
 *   At REVIEW_AT reports, an open post goes back to "pending" (off the Wishlist)
 *   until a moderator looks at it. Posts already marked Planned or Done stay up.
 *   Needs the class code or a sign-in (401, code "class_code").
 *   400 bad input · 404 unknown or not public · 429 too many · 500 storage failure
 */

declare(strict_types=1);

require __DIR__ . '/../lib/response.php';
require __DIR__ . '/../lib/storage.php';
require __DIR__ . '/../lib/security.php';

const REPORT_REASONS = ['spam', 'offensive', 'personal', 'wrong-place', 'other'];
const REVIEW_AT = 3;            // reports before an open post is taken down for review
const REPORT_LIMIT = 10;        // reports per connection...
const REPORT_WINDOW = 10 * 60;  // ...per 10 minutes

require_method(['POST']);
require_fetch_header();
$reporter = voter_hash(require_participant());

if (rate_limited('report', REPORT_LIMIT, REPORT_WINDOW)) {
    header('Retry-After: ' . REPORT_WINDOW);
    json_error('You have sent a lot of reports. Please wait a few minutes.', 429);
}

$body = read_json_body();

if (!isset($body['id']) || !is_string($body['id']) || empty(trim($body['id']))) {
    json_error('id is required', 400);
}
if (!isset($body['reason']) || !in_array($body['reason'], REPORT_REASONS, true)) {
    json_error('Please choose a reason for the report', 400);
}
$id = trim($body['id']);

try {
    $result = update_locked(function (array &$store) use ($id, $reporter) {
        foreach ($store['suggestions'] as &$s) {
            if ($s['id'] === $id && is_public($s)) {
                if (in_array($reporter, $s['reporters'], true)) {
                    return 'already';   // one report per person per post
                }
                $s['reporters'][] = $reporter;
                $s['reports'] = (int)$s['reports'] + 1;
                if ($s['reports'] >= REVIEW_AT && $s['status'] === 'open') {
                    $s['status'] = 'pending';
                }
                return ['id' => $s['id'], 'underReview' => $s['status'] === 'pending'];
            }
        }
        return null;
    });
} catch (StorageException | JsonException $e) {
    error_log('[report] ' . $e->getMessage());
    json_error('Could not send your report. Please try again.', 500);
}

if ($result === null) {
    json_error('Suggestion not found', 404);
}
if ($result === 'already') {
    json_error('You have already reported this suggestion. A moderator will look at it.', 409, 'already_reported');
}

record_hit('report', REPORT_WINDOW);
json_ok($result);
