<?php
/*
 * The template's API entry point, adapted for the Course Feedback & Suggestion Box.
 * It passes each request to the real endpoints in api/, so there is only one copy
 * of the checks and only one piece of code that writes the data file.
 *
 *   GET  api.php                         same as GET  api/suggestions.php
 *   POST api.php                         same as POST api/suggestions.php
 *   POST api.php?action=upvote           same as POST api/upvote.php
 *   POST api.php?action=status           same as POST api/status.php
 *
 * (The template's example version saved {name, details} items. It wrote to the same
 * DATA_FILE as our app, so leaving it in place could have damaged the suggestions.)
 */

$action = isset($_GET['action']) && is_string($_GET['action']) ? $_GET['action'] : '';

if ($action === 'upvote') {
    require __DIR__ . '/api/upvote.php';
} elseif ($action === 'status') {
    require __DIR__ . '/api/status.php';
} else {
    require __DIR__ . '/api/suggestions.php';
}
<?php
/*
 * The template's API entry point, adapted for the Course Feedback & Suggestion Box.
 * It passes each request to the real endpoints in api/, so there is only one copy
 * of the checks and only one piece of code that writes the data file.
 *
 *   GET  api.php                         same as GET  api/suggestions.php
 *   POST api.php                         same as POST api/suggestions.php
 *   POST api.php?action=upvote           same as POST api/upvote.php
 *   POST api.php?action=status           same as POST api/status.php
 *   POST api.php?action=report           same as POST api/report.php
 *   POST api.php?action=reply            same as POST api/reply.php
 *   GET/POST api.php?action=comments     same as api/comments.php
 *
 * (The template's example version saved {name, details} items. It wrote to the same
 * DATA_FILE as our app, so leaving it in place could have damaged the suggestions.)
 */

$action = isset($_GET['action']) && is_string($_GET['action']) ? $_GET['action'] : '';

if ($action === 'upvote') {
    require __DIR__ . '/api/upvote.php';
} elseif ($action === 'status') {
    require __DIR__ . '/api/status.php';
} elseif ($action === 'report') {
    require __DIR__ . '/api/report.php';
} elseif ($action === 'reply') {
    require __DIR__ . '/api/reply.php';
} elseif ($action === 'comments') {
    require __DIR__ . '/api/comments.php';
} else {
    require __DIR__ . '/api/suggestions.php';
}
