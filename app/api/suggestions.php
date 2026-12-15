<?php
/**
 * api/suggestions.php
 *   GET  ?category=<category>|all  &audience=<audience>|all  &sort=top|new|discussed
 *        → 200 [suggestions]   (only approved ones: open, planned, done)
 *   GET  ?mine=<id>,<id>,...   (up to 20 ids the browser saved when it posted them)
 *        → 200 [{id, status, upvotes, downvotes, comment_count, reply}]
 *        Lets a student follow their own posts, including ones still waiting for review.
 *        It never sends the message text, so a guessed id shows nothing private.
 *   POST {category, audience, module_code?, message, tags?}
 *        → 201 suggestion      (students: status "pending" until a moderator approves it;
 *                               signed-in course reps, lecturers and staff: live at once,
 *                               with their role shown as "From")
 *        tags: up to 3 topic tags, only for category "general" (see lib/categories.php)
 *
 * Posting needs the class code or a sign-in (401, code "class_code").
 * Posting is protected by: a rate limit (429), a hidden bot-trap field (400),
 * an abusive-word filter (422), a duplicate check (409) and, for anonymous
 * students, moderation before anything appears.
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
const MINE_MAX = 20;            // ids per "My suggestions" request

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

// A text value from the address bar. Arrays (e.g. ?sort[]=x) become '?', which the checks reject.
function query_value(string $name, string $default): string
{
    if (!isset($_GET[$name])) {
        return $default;
    }
    return is_string($_GET[$name]) ? trim($_GET[$name]) : '?';
}

function handle_get(): void
{
    if (isset($_GET['mine'])) {
        handle_mine();
        return;
    }
    $category = query_value('category', 'all');
    $audience = query_value('audience', 'all');
    $sort     = query_value('sort', 'new');

    if ($category !== '' && $category !== 'all' && !in_array($category, CATEGORIES, true)) {
        json_error('Unknown category', 400);
    }
    if ($audience !== '' && $audience !== 'all' && !array_key_exists($audience, AUDIENCE_LABELS)) {
        json_error('Unknown audience', 400);
    }
    if (!in_array($sort, ['top', 'new', 'discussed'], true)) {
        json_error('Unknown sort order', 400);
    }

    // Only approved suggestions are public: not pending (waiting for a moderator) or hidden
    $items = array_values(array_filter(read_all(), 'is_public'));

    if ($category !== '' && $category !== 'all') {
        $items = array_values(array_filter($items, fn($s) => $s['category'] === $category));
    }
    if ($audience !== '' && $audience !== 'all') {
        $items = array_values(array_filter($items, fn($s) => $s['audience'] === $audience));
    }

    $key = participant_key();
    $voterHash = $key !== null ? voter_hash($key) : null;
    $items = array_map(fn($s) => public_view($s, $voterHash), $items);

    usort($items, function ($a, $b) use ($sort) {
        if ($sort === 'top' && $a['upvotes'] !== $b['upvotes']) {
            return $b['upvotes'] <=> $a['upvotes'];
        }
        if ($sort === 'discussed' && $a['comment_count'] !== $b['comment_count']) {
            return $b['comment_count'] <=> $a['comment_count'];
        }
        return strcmp($b['created_at'], $a['created_at']);   // newest first
    });

    json_ok($items);
}

/** Status of the visitor's own suggestions, by id (no message text is sent back). */
function handle_mine(): void
{
    $raw = is_string($_GET['mine']) ? $_GET['mine'] : '';
    $ids = array_values(array_unique(array_filter(explode(',', $raw), 'strlen')));
    if (empty($ids) || count($ids) > MINE_MAX) {
        json_error('Send between 1 and ' . MINE_MAX . ' suggestion ids', 400);
    }
    foreach ($ids as $id) {
        if (!preg_match('/^s_[a-z0-9]{8,20}$/', $id)) {
            json_error('Invalid suggestion id', 400);
        }
    }
    $wanted = array_flip($ids);
    $found = [];
    foreach (read_all() as $s) {
        if (!isset($wanted[$s['id']])) {
            continue;
        }
        $view = public_view($s);
        $found[] = [
            'id'            => $s['id'],
            'status'        => $view['status'],
            'upvotes'       => (int)$view['upvotes'],
            'downvotes'     => (int)$view['downvotes'],
            'comment_count' => $view['comment_count'],
            'reply'         => $view['reply'],
        ];
    }
    json_ok($found);
}

function handle_post(): void
{
    require_fetch_header();
    require_participant();   // class code or sign-in: keeps people outside the course out

    // Too many suggestions from this connection recently?
    if (rate_limited('post', POST_LIMIT, POST_WINDOW)) {
        header('Retry-After: ' . POST_WINDOW);
        json_error('You have posted a lot of suggestions. Please wait a few minutes and try again.', 429);
    }

    $body = read_json_body();
    refuse_bots($body);

    // category — required, must be one of the allowed values
    if (!isset($body['category']) || empty($body['category'])) {
        json_error('category is required', 400);
    }
    if (!is_string($body['category']) || !in_array($body['category'], CATEGORIES, true)) {
        json_error('Please choose a category from the list', 400);
    }
    $category = $body['category'];

    // audience — who it is for, required, one of the allowed values
    if (!isset($body['audience']) || empty($body['audience'])) {
        json_error('Please choose who this suggestion is for', 400);
    }
    if (!is_string($body['audience']) || !array_key_exists($body['audience'], AUDIENCE_LABELS)) {
        json_error('Please choose who this suggestion is for from the list', 400);
    }
    $audience = $body['audience'];

    // message — required, tags stripped, 10–500 characters, no abusive words
    if (!isset($body['message'])) {
        json_error('message is required', 400);
    }
    $message = clean_user_text($body['message'], MSG_MIN, MSG_MAX, 'Suggestion');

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

    // Who is posting: an anonymous student, or a signed-in course rep, lecturer or staff member.
    // Signed-in people can still choose to post anonymously (they are then treated as a student).
    $author = author_role();
    if (!empty($body['anonymous']) && $author !== 'student') {
        $author = 'student';
    }

    $new = [
        'id'          => uniqid('s_'),     // set by the server only
        'category'    => $category,
        'module_code' => $module,
        'message'     => $message,
        'tags'        => $tags,
        'upvotes'     => 0,
        'downvotes'   => 0,
        'created_at'  => gmdate('c'),
        // Anonymous posts wait for a moderator; verified roles go live straight away
        'status'      => $author === 'student' ? 'pending' : 'open',
        'author'      => $author,
        'author_name' => $author === 'student' ? null : author_name(), // students stay anonymous
        'audience'    => $audience,
        'reports'     => 0,
        'reply'       => null,
        'comments'    => [],
    ];

    // Inside the lock: refuse an exact repeat of a suggestion that is already on the board
    // (or already waiting for review)
    $key = normalise_message($message);
    $added = update_locked(function (array &$store) use ($new, $key) {
        foreach ($store['suggestions'] as $s) {
            if ($s['status'] !== 'hidden' && normalise_message($s['message']) === $key) {
                return false;
            }
        }
        array_unshift($store['suggestions'], $new);
        return true;
    });

    if (!$added) {
        json_error('This suggestion is already on the Wishlist or waiting for review. Please upvote it instead.', 409);
    }

    record_hit('post', POST_WINDOW);
    json_ok(public_view($new), 201);
}
