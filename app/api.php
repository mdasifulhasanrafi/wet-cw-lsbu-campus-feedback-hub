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
