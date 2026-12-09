<?php
/**
 * api/admin.php — the staff dashboard's API. Everything except login needs the admin cookie.
 *
 *   GET  ?action=session                              → {loggedIn}
 *   POST ?action=login   {password}                   → {loggedIn: true}   (5 wrong tries = 15 min wait)
 *   POST ?action=logout                               → {loggedIn: false}
 *   GET  ?action=list    &from&to&category&status&tag → {items, stats}
 *   GET  ?action=export  &from&to&category&status&tag → CSV file download
 *   POST ?action=delete  {id}                         → {id}
 *
 *   from / to are dates (YYYY-MM-DD, UK time), both optional, both inclusive.
 *   Status changes use api/status.php.
 */

declare(strict_types=1);

require __DIR__ . '/../lib/response.php';
require __DIR__ . '/../lib/storage.php';
require __DIR__ . '/../lib/security.php';

const LOGIN_LIMIT = 5;
const LOGIN_WINDOW = 15 * 60;
const ADMIN_STATUSES = ['open', 'planned', 'done', 'hidden'];
const UK = 'Europe/London';

$method = require_method(['GET', 'POST']);
$action = isset($_GET['action']) && is_string($_GET['action']) ? $_GET['action'] : '';

try {
    if ($method === 'GET' && $action === 'session') {
        json_ok(['loggedIn' => is_admin()]);
    }

    if ($method === 'POST' && $action === 'login') {
        require_fetch_header();
        if (rate_limited('login', LOGIN_LIMIT, LOGIN_WINDOW)) {
            header('Retry-After: ' . LOGIN_WINDOW);
            json_error('Too many wrong passwords. Please wait 15 minutes.', 429);
        }
        $body = read_json_body();
        $password = isset($body['password']) && is_string($body['password']) ? $body['password'] : '';
        if (empty($password) || !check_admin_password($password)) {
            record_hit('login', LOGIN_WINDOW);
            json_error('Wrong password', 401);
        }
        set_admin_cookie();
        json_ok(['loggedIn' => true]);
    }

    if ($method === 'POST' && $action === 'logout') {
        require_fetch_header();
        clear_admin_cookie();
        json_ok(['loggedIn' => false]);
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
        json_ok(['items' => $items, 'stats' => make_stats($items)]);
    }

    if ($method === 'POST' && $action === 'delete') {
        require_fetch_header();
        $body = read_json_body();
        if (!isset($body['id']) || !is_string($body['id']) || empty(trim($body['id']))) {
            json_error('id is required', 400);
        }
        $id = trim($body['id']);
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
    if ($status !== 'all' && !in_array($status, ADMIN_STATUSES, true)) {
        json_error('Unknown status', 400);
    }
    if ($tag !== 'all' && !array_key_exists($tag, TAG_LABELS)) {
        json_error('Unknown tag', 400);
    }
    return ['from' => $from, 'to' => $to, 'category' => $category, 'status' => $status, 'tag' => $tag];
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
        if ($f['status'] !== 'all' && ($s['status'] ?? 'open') !== $f['status']) return false;
        if ($f['tag'] !== 'all' && !in_array($f['tag'], $s['tags'] ?? [], true)) return false;
        return true;
    }));
}

// Totals for the dashboard cards and bars.
function make_stats(array $items): array
{
    $byCategory = array_fill_keys(CATEGORIES, 0);
    $byStatus = array_fill_keys(ADMIN_STATUSES, 0);
    $byTag = [];
    $votes = 0;
    foreach ($items as $s) {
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
        'byCategory' => $byCategory,
        'byStatus' => $byStatus,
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
    fputcsv($out, ['Date (UK)', 'Time (UK)', 'Category', 'Tags', 'Module code', 'Suggestion', 'Upvotes', 'Status', 'ID'], ',', '"', '');
    foreach ($items as $s) {
        $when = (new DateTimeImmutable($s['created_at']))->setTimezone(new DateTimeZone(UK));
        fputcsv($out, [
            $when->format('Y-m-d'),
            $when->format('H:i'),
            CATEGORY_LABELS[$s['category']] ?? $s['category'],
            implode('; ', array_map(fn($t) => TAG_LABELS[$t] ?? $t, $s['tags'] ?? [])),
            $s['module_code'] ?? '',
            safe_cell($s['message']),
            (int)$s['upvotes'],
            ucfirst($s['status'] ?? 'open'),
            $s['id'],
        ], ',', '"', '');
    }
    fclose($out);
    exit;
}
