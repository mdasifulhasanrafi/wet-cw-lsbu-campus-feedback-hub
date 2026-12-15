<?php
/**
 * lib/storage.php — the ONLY file that opens the suggestions data file.
 *
 * read_all()       shared lock, read, decode
 * update_locked()  exclusive lock around the whole read-modify-write,
 *                  so two requests at the same moment can't overwrite each other.
 * with_defaults()  fills in fields added later (votes down, reports, replies,
 *                  comments...), so suggestions saved by older versions still work.
 */

declare(strict_types=1);

// Starting data shipped with the code (sample suggestions).
const SEED_FILE = __DIR__ . '/../data/suggestions.json';

// Where suggestions are actually saved.
// Locally this is the seed file itself. On Wasmer Edge, app.yaml sets DATA_FILE
// to a file on a persistent storage volume, so data survives redeploys.
define('DATA_FILE', getenv('DATA_FILE') ?: SEED_FILE);

require_once __DIR__ . '/categories.php';
const CATEGORIES = ['lecture', 'lab', 'revision', 'assessment', 'online', 'timetable', 'support', 'general'];

// pending = waiting for a moderator; hidden = removed from the public Wishlist.
const STATUSES = ['pending', 'open', 'planned', 'done', 'hidden'];
const PUBLIC_STATUSES = ['open', 'planned', 'done'];

class StorageException extends RuntimeException {}

/** First run on a fresh volume: copy the seed data across so the Wishlist isn't empty. */
function ensure_data_file(): void
{
    if (DATA_FILE === SEED_FILE || is_file(DATA_FILE)) {
        return;
    }
    $dir = dirname(DATA_FILE);
    if (!is_dir($dir) && !@mkdir($dir, 0775, true)) {
        throw new StorageException('Cannot create data directory');
    }
    if (!@copy(SEED_FILE, DATA_FILE)) {
        throw new StorageException('Cannot create data file');
    }
}

/**
 * Take a lock on the file. Some hosting platforms (WebAssembly runtimes such as
 * Wasmer) don't support flock(); there we log it and carry on, and rely on
 * PHP's built-in server, which handles one request at a time.
 */
function lock_file($fh, int $mode): void
{
    if (!@flock($fh, $mode)) {
        error_log('[storage] flock() not available, continuing without a file lock');
    }
}

/** String length that works even if the mbstring extension is missing. */
function text_length(string $text): int
{
    if (function_exists('mb_strlen')) {
        return mb_strlen($text, 'UTF-8');
    }
    // Fallback: count UTF-8 characters by ignoring continuation bytes.
    return strlen(preg_replace('/[\x80-\xBF]/', '', $text) ?? $text);
}

/** Decode file contents; throws instead of returning bad data. */
function decode_store(string $raw): array
{
    if (trim($raw) === '') {
        // Empty file: start a fresh store.
        return ['version' => 1, 'updated_at' => gmdate('c'), 'suggestions' => []];
    }
    $store = json_decode($raw, true);
    if (json_last_error() !== JSON_ERROR_NONE) {
        throw new StorageException('Data file is corrupt: ' . json_last_error_msg());
    }
    if (!is_array($store) || !isset($store['suggestions']) || !is_array($store['suggestions'])) {
        throw new StorageException('Data file has an unexpected shape');
    }
    return $store;
}

/** One suggestion with every field present (older records get the defaults). */
function with_defaults(array $s): array
{
    $s += [
        'tags'      => [],
        'author'    => 'student',
        'author_name' => null,
        'audience'  => 'everyone',
        'downvotes' => 0,
        'reports'   => 0,
        'reply'     => null,
        'comments'  => [],
        'voters'    => [],   // scrambled voter ID => ['d' => 'up'|'down', 't' => time], for one vote each
        'reporters' => [],   // scrambled voter IDs that reported it, for one report each
        'status'    => 'open',
    ];
    if (!is_array($s['comments'])) {
        $s['comments'] = [];
    }
    foreach (['voters', 'reporters'] as $list) {
        if (!is_array($s[$list])) {
            $s[$list] = [];
        }
    }
    return $s;
}

/**
 * What the public may see of a suggestion: only approved comments, no report count
 * and no voter list (those are for moderators only). my_vote tells this visitor
 * how they voted, so their buttons stay locked in any browser.
 */
function public_view(array $s, ?string $voterHash = null): array
{
    $s = with_defaults($s);
    $visible = array_values(array_filter($s['comments'], fn($c) => ($c['status'] ?? '') === 'visible'));
    $s['my_vote'] = $voterHash !== null ? ($s['voters'][$voterHash]['d'] ?? null) : null;
    unset($s['reports'], $s['comments'], $s['voters'], $s['reporters']);
    $s['comment_count'] = count($visible);
    return $s;
}

/** Votes in the last $seconds (for spotting a sudden wave of votes). */
function recent_votes(array $s, int $seconds = 3600): int
{
    $since = time() - $seconds;
    return count(array_filter($s['voters'] ?? [], fn($v) => ($v['t'] ?? 0) >= $since));
}

function is_public(array $s): bool
{
    return in_array($s['status'] ?? 'open', PUBLIC_STATUSES, true);
}

/** Return every suggestion (read-only, shared lock). */
function read_all(): array
{
    ensure_data_file();
    $fh = @fopen(DATA_FILE, 'r');
    if ($fh === false) {
        throw new StorageException('Cannot open data file');
    }
    try {
        lock_file($fh, LOCK_SH);
        $raw = stream_get_contents($fh);
        @flock($fh, LOCK_UN);
    } finally {
        fclose($fh);
    }
    return array_map('with_defaults', decode_store($raw === false ? '' : $raw)['suggestions']);
}

/**
 * Run $mutator on the store while holding an exclusive lock.
 * $mutator receives the store array by reference and may return a value,
 * which update_locked() passes back to the caller.
 * If decoding fails, the file is NEVER overwritten.
 */
function update_locked(callable $mutator)
{
    ensure_data_file();
    $fh = @fopen(DATA_FILE, 'c+');           // create if missing, don't truncate
    if ($fh === false) {
        throw new StorageException('Cannot open data file');
    }
    try {
        lock_file($fh, LOCK_EX);
        $raw = stream_get_contents($fh);
        $store = decode_store($raw === false ? '' : $raw);   // throws on corrupt JSON
        $store['suggestions'] = array_map('with_defaults', $store['suggestions']);
        $store['version'] = 2;

        $result = $mutator($store);

        $store['updated_at'] = gmdate('c');
        $json = json_encode($store, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES
            | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

        ftruncate($fh, 0);
        rewind($fh);
        if (fwrite($fh, $json . "\n") === false) {
            throw new StorageException('Cannot write data file');
        }
        fflush($fh);
        @flock($fh, LOCK_UN);
        return $result;
    } finally {
        fclose($fh);
    }
}
