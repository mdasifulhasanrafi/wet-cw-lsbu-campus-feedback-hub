<?php
/**
 * api/admin.php — sign-in for every role, and the staff dashboard's API.
 *
 *   Anyone:
 *   GET  ?action=session                     → {loggedIn, role, roleLabel, name, email}
 *   POST ?action=login   {email, password}   → {loggedIn: true, role, roleLabel, name, email}   (5 wrong tries = 15 min wait)
 *        accounts are in lib/users.php (staff | lecturer | rep)
 *   POST ?action=logout                      → {loggedIn: false}
 *   POST ?action=join    {code}              → {classMember: true}   class code for students (10 tries an hour)
 *
 *   Staff only:
 *   GET  ?action=list    &from&to&category&status&tag&audience&author → {items, stats}
 *   GET  ?action=export  (same filters)      → CSV file download
 *   GET  ?action=queue                       → {posts, reported, comments, spikes}   the moderation queue
 *   POST ?action=delete          {id}                       → {id}
 *   POST ?action=comment_status  {id, comment_id, status}   → {id, comment_id, status}  (visible | hidden)
 *   POST ?action=comment_delete  {id, comment_id}           → {id, comment_id}
 *   POST ?action=clear_reports   {id}                       → {id}
 *   POST ?action=reset_votes     {id}                       → {id, upvotes: 0, downvotes: 0}
 *
 *   from / to are dates (YYYY-MM-DD, UK time), both optional, both inclusive.
 *   Status changes (including approving a pending post) use api/status.php.
 *   Official replies use api/reply.php.
 */

declare(strict_types=1);

require __DIR__ . '/../lib/response.php';
require __DIR__ . '/../lib/storage.php';
require __DIR__ . '/../lib/security.php';

const LOGIN_LIMIT = 5;
const LOGIN_WINDOW = 15 * 60;
const JOIN_LIMIT = 10;          // class-code attempts per connection (right or wrong)...
const JOIN_WINDOW = 60 * 60;    // ...per hour, so nobody can mint lots of voter IDs
const SPIKE_VOTES = 15;         // this many votes on one post in an hour gets flagged for staff
const UK = 'Europe/London';

$method = require_method(['GET', 'POST']);
$action = isset($_GET['action']) && is_string($_GET['action']) ? $_GET['action'] : '';

try {
    if ($method === 'GET' && $action === 'session') {
        json_ok(session_info(current_user()));
    }

    if ($method === 'POST' && $action === 'login') {
        require_fetch_header();
        if (rate_limited('login', LOGIN_LIMIT, LOGIN_WINDOW)) {
            header('Retry-After: ' . LOGIN_WINDOW);
            json_error('Too many wrong passwords. Please wait 15 minutes.', 429);
        }
        $body = read_json_body();
        $email = isset($body['email']) && is_string($body['email']) ? trim($body['email']) : '';
        $password = isset($body['password']) && is_string($body['password']) ? $body['password'] : '';
        if (empty($email) || !filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 254) {
            json_error('Please enter your university email address', 400);
        }
        if (empty($password) || strlen($password) > 200) {
            json_error('Please enter your password', 400);
        }
        $user = check_login($email, $password);
        if ($user === null) {
            record_hit('login', LOGIN_WINDOW);
            json_error('Wrong email or password', 401); // never says which, so emails can't be guessed
        }
        set_login_cookie($user);
        json_ok(session_info($user));
    }

    if ($method === 'POST' && $action === 'join') {
        require_fetch_header();
        if (rate_limited('join', JOIN_LIMIT, JOIN_WINDOW)) {
            header('Retry-After: ' . JOIN_WINDOW);
            json_error('Too many class-code attempts from your connection. Please try again later.', 429);
        }
        record_hit('join', JOIN_WINDOW);
        $body = read_json_body();
        $code = isset($body['code']) && is_string($body['code']) ? $body['code'] : '';
        if (trim($code) === '' || !check_class_code($code)) {
            json_error('That class code is not right. Check Moodle or ask your lecturer.', 401);
        }
        set_class_cookie();
        json_ok(['classMember' => true]);
    }

    if ($method === 'POST' && $action === 'logout') {
        require_fetch_header();
        clear_login_cookie();
        json_ok(session_info(null));
    }

    // Everything below is staff only
    require_admin();

    if ($method === 'GET' && ($action === 'list' || $action === 'export')) {
        $filters = read_filters();
        $items = filter_items(read_all(), $filters);
        usort($items, fn($a, $b) => strcmp($b['created_at'], $a['created_at'])); // newest first
        if ($action === 'export') {
            send_csv($items, $filters);
        }
        json_ok(['items' => array_map('staff_view', $items), 'stats' => make_stats($items)]);
    }

    if ($method === 'GET' && $action === 'queue') {
        json_ok(make_queue(read_all()));
    }

    if ($method === 'POST' && in_array($action, ['comment_status', 'comment_delete'], true)) {
        require_fetch_header();
        $body = read_json_body();
        $id = required_id($body, 'id');
        $commentId = required_id($body, 'comment_id');
        $status = null;
        if ($action === 'comment_status') {
            $status = $body['status'] ?? '';
            if (!in_array($status, ['visible', 'hidden'], true)) {
                json_error('status must be visible or hidden', 400);
            }
        }
        $done = update_locked(function (array &$store) use ($id, $commentId, $status) {
            foreach ($store['suggestions'] as &$s) {
                if ($s['id'] !== $id) {
                    continue;
                }
                foreach ($s['comments'] as $i => &$c) {
                    if ($c['id'] === $commentId) {
                        if ($status === null) {
                            array_splice($s['comments'], $i, 1);   // delete
                        } else {
                            $c['status'] = $status;
                        }
                        return true;
                    }
                }
            }
            return false;
        });
        if (!$done) {
            json_error('Comment not found', 404);
        }
        json_ok(['id' => $id, 'comment_id' => $commentId] + ($status ? ['status' => $status] : []));
    }

    if ($method === 'POST' && $action === 'reset_votes') {
        require_fetch_header();
        $id = required_id(read_json_body(), 'id');
        $done = update_locked(function (array &$store) use ($id) {
            foreach ($store['suggestions'] as &$s) {
                if ($s['id'] === $id) {
                    $s['upvotes'] = 0;
                    $s['downvotes'] = 0;
                    $s['voters'] = [];   // everyone may vote again
                    return true;
                }
            }
            return false;
        });
        if (!$done) {
            json_error('Suggestion not found', 404);
        }
        json_ok(['id' => $id, 'upvotes' => 0, 'downvotes' => 0]);
    }

    if ($method === 'POST' && $action === 'clear_reports') {
        require_fetch_header();
        $id = required_id(read_json_body(), 'id');
        $done = update_locked(function (array &$store) use ($id) {
            foreach ($store['suggestions'] as &$s) {
                if ($s['id'] === $id) {
                    $s['reports'] = 0;
                    $s['reporters'] = [];
                    return true;
                }
            }
            return false;
        });
        if (!$done) {
            json_error('Suggestion not found', 404);
        }
        json_ok(['id' => $id]);
    }

    if ($method === 'POST' && $action === 'delete') {
        require_fetch_header();
        $id = required_id(read_json_body(), 'id');
        $deleted = update_locked(function (array &$store) use ($id) {
            $before = count($store['suggestions']);
            $store['suggestions'] = array_values(array_filter($store['suggestions'], fn($s) => $s['id'] !== $id));
            return count($store['suggestions']) < $before;
        });
        if (!$deleted) {
            json_error('Suggestion not found', 404);
        }
        json_ok(['id' => $id]);
    }

    json_error('Unknown action', 400);
} catch (StorageException | JsonException $e) {
    error_log('[admin] ' . $e->getMessage());
    json_error('Could not access saved suggestions. Please try again.', 500);
}

// ----- Helpers -----

function session_info(?array $user): array
{
    $member = class_voter() !== null;
    $role = $user['role'] ?? null;
    return [
        'loggedIn'    => $user !== null,
        'role'        => $role,
        'roleLabel'   => $role !== null ? AUTHOR_LABELS[$role] : null,
        'name'        => $user['name'] ?? null,
        'email'       => $user['email'] ?? null,
        'classMember' => $member,
        // may post, vote, comment and report
        'canTakePart' => $member || $role !== null,
    ];
}

/** For the dashboard: no voter or reporter lists, just how many votes came in the last hour. */
function staff_view(array $s): array
{
    $s['recent_votes'] = recent_votes($s);
    unset($s['voters'], $s['reporters']);
    return $s;
}

function required_id(array $body, string $name): string
{
    if (!isset($body[$name]) || !is_string($body[$name]) || empty(trim($body[$name]))) {
        json_error($name . ' is required', 400);
    }
    return trim($body[$name]);
}

// What is waiting for a moderator: new posts, reported posts, and new comments.
function make_queue(array $all): array
{
    $posts = [];
    $reported = [];
    $comments = [];
    $spikes = [];
    foreach ($all as $s) {
        if ($s['status'] === 'pending') {
            $posts[] = staff_view($s);
        } elseif ($s['reports'] > 0 && $s['status'] !== 'hidden') {
            $reported[] = staff_view($s);
        }
        if (recent_votes($s) >= SPIKE_VOTES) {
            $spikes[] = staff_view($s);
        }
        foreach ($s['comments'] as $c) {
            if ($c['status'] === 'pending') {
                $comments[] = $c + ['suggestion_id' => $s['id'], 'suggestion' => $s['message']];
            }
        }
    }
    $oldestFirst = fn($a, $b) => strcmp($a['created_at'], $b['created_at']);
    usort($posts, $oldestFirst);
    usort($comments, $oldestFirst);
    usort($reported, fn($a, $b) => $b['reports'] <=> $a['reports']);
    usort($spikes, fn($a, $b) => $b['recent_votes'] <=> $a['recent_votes']);
    return ['posts' => $posts, 'reported' => $reported, 'comments' => $comments, 'spikes' => $spikes];
}

// A text value from the address bar. Arrays (e.g. ?tag[]=x) become '?', which the checks reject.
function query_text(string $name, string $default): string
{
    if (!isset($_GET[$name])) {
        return $default;
    }
    return is_string($_GET[$name]) ? trim($_GET[$name]) : '?';
}

// Read and check the filters from the address. Sends 400 if any is wrong.
function read_filters(): array
{
    $from = query_text('from', '');
    $to = query_text('to', '');
    $category = query_text('category', 'all');
    $status = query_text('status', 'all');
    $tag = query_text('tag', 'all');
    $audience = query_text('audience', 'all');
    $author = query_text('author', 'all');

    foreach (['from' => $from, 'to' => $to] as $name => $date) {
        if ($date !== '' && !valid_date($date)) {
            json_error($name . ' must be a date like 2026-12-08', 400);
        }
    }
    if ($from !== '' && $to !== '' && $from > $to) {
        json_error('The start date must be before the end date', 400);
    }
    if ($category !== 'all' && !in_array($category, CATEGORIES, true)) {
        json_error('Unknown category', 400);
    }
    if ($status !== 'all' && $status !== 'reported' && !in_array($status, STATUSES, true)) {
        json_error('Unknown status', 400);
    }
    if ($tag !== 'all' && !array_key_exists($tag, TAG_LABELS)) {
        json_error('Unknown tag', 400);
    }
    if ($audience !== 'all' && !array_key_exists($audience, AUDIENCE_LABELS)) {
        json_error('Unknown audience', 400);
    }
    if ($author !== 'all' && !array_key_exists($author, AUTHOR_LABELS)) {
        json_error('Unknown author', 400);
    }
    return ['from' => $from, 'to' => $to, 'category' => $category, 'status' => $status, 'tag' => $tag,
            'audience' => $audience, 'author' => $author];
}

function valid_date(string $date): bool
{
    if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $date, $m)) {
        return false;
    }
    return checkdate((int)$m[2], (int)$m[3], (int)$m[1]);
}

// The day a suggestion was posted, in UK time (so "today" matches the clock in London).
function uk_day(string $iso): string
{
    return (new DateTimeImmutable($iso))->setTimezone(new DateTimeZone(UK))->format('Y-m-d');
}

function filter_items(array $items, array $f): array
{
    return array_values(array_filter($items, function ($s) use ($f) {
        $day = uk_day($s['created_at']);
        if ($f['from'] !== '' && $day < $f['from']) return false;
        if ($f['to'] !== '' && $day > $f['to']) return false;
        if ($f['category'] !== 'all' && $s['category'] !== $f['category']) return false;
        if ($f['status'] === 'reported' && $s['reports'] < 1) return false;
        if ($f['status'] !== 'all' && $f['status'] !== 'reported' && $s['status'] !== $f['status']) return false;
        if ($f['tag'] !== 'all' && !in_array($f['tag'], $s['tags'], true)) return false;
        if ($f['audience'] !== 'all' && $s['audience'] !== $f['audience']) return false;
        if ($f['author'] !== 'all' && $s['author'] !== $f['author']) return false;
        return true;
    }));
}

// Totals for the dashboard cards and bars.
function make_stats(array $items): array
{
    $byCategory = array_fill_keys(CATEGORIES, 0);
    $byStatus = array_fill_keys(STATUSES, 0);
    $byAudience = array_fill_keys(array_keys(AUDIENCE_LABELS), 0);
    $byTag = [];
    $votes = 0;
    $downvotes = 0;
    $reported = 0;
    $comments = 0;
    foreach ($items as $s) {
        $byAudience[$s['audience']] = ($byAudience[$s['audience']] ?? 0) + 1;
        $downvotes += (int)$s['downvotes'];
        $reported += $s['reports'] > 0 ? 1 : 0;
        $comments += count($s['comments']);
        foreach ($s['tags'] ?? [] as $t) {
            $byTag[$t] = ($byTag[$t] ?? 0) + 1;
        }
        $byCategory[$s['category']] = ($byCategory[$s['category']] ?? 0) + 1;
        $byStatus[$s['status'] ?? 'open'] = ($byStatus[$s['status'] ?? 'open'] ?? 0) + 1;
        $votes += (int)$s['upvotes'];
    }
    $top = $items;
    usort($top, fn($a, $b) => $b['upvotes'] <=> $a['upvotes']);
    return [
        'total' => count($items),
        'votes' => $votes,
        'downvotes' => $downvotes,
        'reported' => $reported,
        'comments' => $comments,
        'byCategory' => $byCategory,
        'byAudience' => $byAudience,
        'byStatus' => $byStatus,
        'unusualVoting' => count(array_filter($items, fn($s) => recent_votes($s) >= SPIKE_VOTES)),
        'byTag' => (function () use ($byTag) { arsort($byTag); return $byTag; })(),
        'top' => array_slice(array_map(fn($s) => ['id' => $s['id'], 'message' => $s['message'], 'upvotes' => $s['upvotes']], $top), 0, 5),
    ];
}

// Spreadsheet apps run cells that start with = + - @ as formulas. A leading ' stops that.
function safe_cell($value): string
{
    $text = (string)$value;
    return preg_match('/^[=+\-@\t\r]/', $text) ? "'" . $text : $text;
}

// Download the filtered suggestions as a CSV file that opens in Excel.
function send_csv(array $items, array $f): void
{
    $name = 'feedback-' . ($f['from'] ?: 'start') . '-to-' . ($f['to'] ?: date('Y-m-d')) . '.csv';
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . $name . '"');
    header('Cache-Control: no-store');
    $out = fopen('php://output', 'w');
    fwrite($out, "\xEF\xBB\xBF"); // tells Excel the file is UTF-8
    fputcsv($out, ['Date (UK)', 'Time (UK)', 'From', 'For', 'Category', 'Tags', 'Module code', 'Suggestion',
        'Upvotes', 'Downvotes', 'Reports', 'Comments', 'Official reply', 'Status', 'ID'], ',', '"', '');
    foreach ($items as $s) {
        $when = (new DateTimeImmutable($s['created_at']))->setTimezone(new DateTimeZone(UK));
        fputcsv($out, [
            $when->format('Y-m-d'),
            $when->format('H:i'),
            (AUTHOR_LABELS[$s['author']] ?? $s['author']) . (!empty($s['author_name']) ? ' (' . $s['author_name'] . ')' : ''),
            AUDIENCE_LABELS[$s['audience']] ?? $s['audience'],
            CATEGORY_LABELS[$s['category']] ?? $s['category'],
            implode('; ', array_map(fn($t) => TAG_LABELS[$t] ?? $t, $s['tags'])),
            $s['module_code'] ?? '',
            safe_cell($s['message']),
            (int)$s['upvotes'],
            (int)$s['downvotes'],
            (int)$s['reports'],
            count(array_filter($s['comments'], fn($c) => $c['status'] === 'visible')),
            $s['reply'] ? safe_cell((AUTHOR_LABELS[$s['reply']['role']] ?? '') . (!empty($s['reply']['name']) ? ' (' . $s['reply']['name'] . ')' : '') . ': ' . $s['reply']['text']) : '',
            ucfirst($s['status']),
            $s['id'],
        ], ',', '"', '');
    }
    fclose($out);
    exit;
}
