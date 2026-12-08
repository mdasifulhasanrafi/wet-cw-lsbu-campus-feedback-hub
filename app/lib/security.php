<?php
/**
 * lib/security.php — staff login, rate limiting and content checks.
 *
 *   is_admin() / require_admin()     staff login with a signed cookie (no database)
 *   require_fetch_header()           blocks cross-site form posts (CSRF)
 *   rate_limited() / record_hit()    limits how often one connection can post, vote or log in
 *   contains_blocked_words()         abusive-word filter
 *   normalise_message()              used to spot duplicate suggestions
 *
 * Needs lib/storage.php first (for DATA_FILE).
 */

declare(strict_types=1);

// ----- Secret key -----
// A random key, made once and kept next to the data file (on the Wasmer volume when live).
// It signs the staff login cookie and scrambles network addresses for rate limiting.
// It's a .php file so that, even if a browser asks for it, the server runs it and shows nothing.
function app_secret(): string
{
    static $secret = null;
    if ($secret !== null) {
        return $secret;
    }
    $fromEnv = getenv('APP_SECRET');
    if ($fromEnv) {
        return $secret = $fromEnv;
    }
    $file = dirname(DATA_FILE) . '/secret.php';
    if (is_file($file)) {
        $loaded = include $file;
        if (is_string($loaded) && strlen($loaded) >= 32) {
            return $secret = $loaded;
        }
    }
    $secret = bin2hex(random_bytes(32));
    if (!is_dir(dirname($file))) {
        @mkdir(dirname($file), 0775, true); // first run on a new storage volume
    }
    @file_put_contents($file, "<?php\nreturn '" . $secret . "';\n", LOCK_EX);
    return $secret;
}

// ----- Staff login -----
// The password is never stored, only its hash. Set ADMIN_PASSWORD_HASH on the host to change it:
//   php -r "echo password_hash('your-new-password', PASSWORD_DEFAULT);"
const DEFAULT_ADMIN_HASH = '$2y$10$yRtPxg0ZH3x9FCl7nAz75eVbVxCgJOvUolutsljqK9QsBisoWv/Ru';
const ADMIN_COOKIE = 'fb_admin';
const ADMIN_SESSION_SECONDS = 2 * 60 * 60; // 2 hours

function check_admin_password(string $password): bool
{
    $hash = getenv('ADMIN_PASSWORD_HASH') ?: DEFAULT_ADMIN_HASH;
    return password_verify($password, $hash);
}

// Cookie value = expiry time + a signature only the server can make, so it can't be forged.
function admin_signature(string $expires): string
{
    return hash_hmac('sha256', 'admin|' . $expires, app_secret());
}

function is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
}

function set_admin_cookie(): void
{
    $expires = (string)(time() + ADMIN_SESSION_SECONDS);
    setcookie(ADMIN_COOKIE, $expires . '.' . admin_signature($expires), [
        'expires' => (int)$expires,
        'path' => '/',
        'httponly' => true,      // JavaScript can't read it
        'samesite' => 'Strict',  // not sent from other sites
        'secure' => is_https(),
    ]);
}

function clear_admin_cookie(): void
{
    setcookie(ADMIN_COOKIE, '', ['expires' => time() - 3600, 'path' => '/', 'httponly' => true, 'samesite' => 'Strict']);
}

function is_admin(): bool
{
    $cookie = $_COOKIE[ADMIN_COOKIE] ?? '';
    $parts = explode('.', $cookie, 2);
    if (count($parts) !== 2 || !ctype_digit($parts[0]) || (int)$parts[0] < time()) {
        return false;
    }
    return hash_equals(admin_signature($parts[0]), $parts[1]);
}

function require_admin(): void
{
    if (!is_admin()) {
        json_error('Please log in as staff', 401);
    }
}

// Every change request must come from our own JavaScript, which adds this header.
// Another website can't add it to a form post, so this blocks CSRF attacks.
function require_fetch_header(): void
{
    if (($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') !== 'fetch') {
        json_error('Request blocked', 403);
    }
}

// ----- Rate limiting -----
// Remembers when each connection last posted, voted or failed to log in.
// Addresses are scrambled with the secret key, so the file never holds a real IP address,
// and nothing here is linked to what anyone wrote: suggestions stay anonymous.
function client_key(): string
{
    $forwarded = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '';
    $ip = $forwarded !== '' ? trim(explode(',', $forwarded)[0]) : ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    return substr(hash_hmac('sha256', $ip, app_secret()), 0, 24);
}

function ratelimit_file(): string
{
    return dirname(DATA_FILE) . '/ratelimit.json';
}

// Opens the rate-limit file under a lock, lets $change edit it, saves it.
function with_ratelimit_file(callable $change)
{
    $fh = @fopen(ratelimit_file(), 'c+');
    if ($fh === false) {
        return null; // can't rate limit: let the request through rather than break the site
    }
    @flock($fh, LOCK_EX);
    $data = json_decode((string)stream_get_contents($fh), true);
    if (!is_array($data)) {
        $data = [];
    }
    $result = $change($data);
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, json_encode($data));
    fflush($fh);
    @flock($fh, LOCK_UN);
    fclose($fh);
    return $result;
}

// How many times this connection did $bucket in the last $window seconds (old entries are removed).
function recent_hits(array &$data, string $bucket, string $key, int $window): int
{
    $cutoff = time() - $window;
    $times = array_values(array_filter($data[$bucket][$key] ?? [], fn($t) => $t > $cutoff));
    if ($times) {
        $data[$bucket][$key] = $times;
    } else {
        unset($data[$bucket][$key]);
    }
    return count($times);
}

function rate_limited(string $bucket, int $max, int $window): bool
{
    $key = client_key();
    return (bool)with_ratelimit_file(function (array &$data) use ($bucket, $key, $max, $window) {
        return recent_hits($data, $bucket, $key, $window) >= $max;
    });
}

function record_hit(string $bucket, int $window): void
{
    $key = client_key();
    with_ratelimit_file(function (array &$data) use ($bucket, $key, $window) {
        recent_hits($data, $bucket, $key, $window);
        $data[$bucket][$key][] = time();
    });
}

// ----- Content checks -----
// Abusive words are refused. The list is short on purpose; add more words here.
const BLOCKED_WORDS = [
    'fuck', 'fucking', 'fucker', 'fck', 'shit', 'shite', 'bullshit', 'bitch', 'bastard', 'cunt',
    'dick', 'dickhead', 'prick', 'wanker', 'twat', 'bollocks', 'arse', 'arsehole', 'asshole',
    'piss', 'pissed', 'slut', 'whore', 'motherfucker', 'retard', 'retarded', 'crap',
];

// Lower-case and undo common tricks such as sh1t or $hit, so they are caught too.
function normalise_for_filter(string $text): string
{
    $text = strtolower($text);
    return strtr($text, ['0' => 'o', '1' => 'i', '3' => 'e', '4' => 'a', '5' => 's', '7' => 't', '@' => 'a', '$' => 's', '!' => 'i']);
}

function contains_blocked_words(string $text): bool
{
    $clean = normalise_for_filter($text);
    foreach (BLOCKED_WORDS as $word) {
        // Whole words only (plus plurals), so "Scunthorpe" or "class" are fine.
        if (preg_match('/\b' . preg_quote($word, '/') . '(s|es)?\b/', $clean)) {
            return true;
        }
    }
    return false;
}

// Same words in the same order = same suggestion, whatever the capitals, spaces or punctuation.
function normalise_message(string $text): string
{
    $text = strtolower($text);
    $text = preg_replace('/[^a-z0-9]+/', ' ', $text) ?? $text;
    return trim($text);
}
