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

// Cookie value = expiry . issued-at (milliseconds) . signature.
// Only the server can make the signature, so the cookie can't be forged or edited.
function admin_signature(string $expires, string $issued): string
{
    return hash_hmac('sha256', 'admin|' . $expires . '|' . $issued, app_secret());
}

// Logging out records the time here. Any login cookie issued before it stops working,
// so a copied cookie is useless after logout. (One shared staff password, so this
// logs out every staff browser: fine for this project.)
function logout_file(): string
{
    return dirname(DATA_FILE) . '/staff-logout.txt';
}

function last_logout_ms(): int
{
    $raw = @file_get_contents(logout_file());
    return ($raw !== false && ctype_digit(trim($raw))) ? (int)trim($raw) : 0;
}

function now_ms(): string
{
    return (string)(int)floor(microtime(true) * 1000);
}

function is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
}

function set_admin_cookie(): void
{
    $expires = (string)(time() + ADMIN_SESSION_SECONDS);
    $issued = now_ms();
    setcookie(ADMIN_COOKIE, $expires . '.' . $issued . '.' . admin_signature($expires, $issued), [
        'expires' => (int)$expires,
        'path' => '/',
        'httponly' => true,      // JavaScript can't read it
        'samesite' => 'Strict',  // not sent from other sites
        'secure' => is_https(),
    ]);
}

function clear_admin_cookie(): void
{
    @file_put_contents(logout_file(), now_ms(), LOCK_EX); // revoke every cookie issued so far
    setcookie(ADMIN_COOKIE, '', ['expires' => time() - 3600, 'path' => '/', 'httponly' => true, 'samesite' => 'Strict']);
}

function is_admin(): bool
{
    $cookie = $_COOKIE[ADMIN_COOKIE] ?? '';
    if (!is_string($cookie)) {
        return false; // e.g. fb_admin[]=x arrives as an array
    }
    $parts = explode('.', $cookie);
    if (count($parts) !== 3 || !ctype_digit($parts[0]) || !ctype_digit($parts[1])) {
        return false;
    }
    [$expires, $issued, $signature] = $parts;
    if ((int)$expires < time() || (int)$issued <= last_logout_ms()) {
        return false; // expired, or issued before the last logout
    }
    return hash_equals(admin_signature($expires, $issued), $signature);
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
// Which address to count. Behind the host's proxy, the real visitor is the LAST entry the
// proxy appended to X-Forwarded-For; anything earlier in that header was typed by the
// visitor and can't be trusted. Because a visitor could still fake the header when there is
// no proxy, every limit below ALSO has a site-wide cap that faking addresses can't dodge.
function client_key(): string
{
    $forwarded = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '';
    if (is_string($forwarded) && $forwarded !== '') {
        $hops = array_map('trim', explode(',', $forwarded));
        $ip = end($hops);
    } else {
        $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    }
    return substr(hash_hmac('sha256', (string)$ip, app_secret()), 0, 24);
}

// Site-wide caps per time window, shared by everyone (on top of the per-connection limits).
const GLOBAL_LIMITS = [
    'post'  => 40,   // new suggestions per 10 minutes, whole site
    'vote'  => 600,  // votes per 10 minutes, whole site
    'login' => 20,   // wrong staff passwords per 15 minutes, whole site
];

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
    $globalMax = GLOBAL_LIMITS[$bucket] ?? PHP_INT_MAX;
    return (bool)with_ratelimit_file(function (array &$data) use ($bucket, $key, $max, $window, $globalMax) {
        return recent_hits($data, $bucket, $key, $window) >= $max
            || recent_hits($data, $bucket, '*all*', $window) >= $globalMax;
    });
}

function record_hit(string $bucket, int $window): void
{
    $key = client_key();
    with_ratelimit_file(function (array &$data) use ($bucket, $key, $window) {
        recent_hits($data, $bucket, $key, $window);
        recent_hits($data, $bucket, '*all*', $window);
        $data[$bucket][$key][] = time();
        $data[$bucket]['*all*'][] = time();
    });
}

// ----- Content checks -----
// Abusive words are refused. The list is short on purpose; add more words here.
const BLOCKED_WORDS = [
    'fuck', 'fucking', 'fucker', 'fck', 'shit', 'shite', 'bullshit', 'bitch', 'bastard', 'cunt',
    'dick', 'dickhead', 'prick', 'wanker', 'twat', 'bollocks', 'arse', 'arsehole', 'asshole',
    'piss', 'pissed', 'slut', 'whore', 'motherfucker', 'retard', 'retarded', 'crap',
];

// Letters from other alphabets that look like English ones (Cyrillic, Greek, Latin variants).
const LOOKALIKES = [
    'а' => 'a', 'е' => 'e', 'ё' => 'e', 'о' => 'o', 'р' => 'p', 'с' => 'c', 'у' => 'y', 'х' => 'x',
    'ѕ' => 's', 'і' => 'i', 'ї' => 'i', 'ј' => 'j', 'һ' => 'h', 'ԁ' => 'd', 'к' => 'k', 'м' => 'm',
    'т' => 't', 'в' => 'b', 'н' => 'h', 'г' => 'r', 'ɡ' => 'g', 'ı' => 'i', 'ℓ' => 'l',
    'α' => 'a', 'ο' => 'o', 'ε' => 'e', 'ι' => 'i', 'κ' => 'k', 'ν' => 'v', 'τ' => 't', 'υ' => 'u',
    'ρ' => 'p', 'χ' => 'x',
];
// Digits and symbols used in place of letters.
const LEET = ['0' => 'o', '1' => 'i', '3' => 'e', '4' => 'a', '5' => 's', '7' => 't', '@' => 'a', '$' => 's', '!' => 'i', '|' => 'i'];
// Endings that turn a blocked word into another blocked word (shitty, fucker, fucking...).
const BLOCKED_ENDINGS = '(?:s|es|y|ty|ted|ter|ters|ting|ing|in|ed|er|ers|head|heads|hole|holes)?';

// Make text comparable: lower case, look-alike letters to English, no accents or
// invisible characters, digits and symbols to letters, and runs of a letter squeezed to one.
function normalise_for_filter(string $text): string
{
    $text = mb_strtolower($text, 'UTF-8');
    $text = strtr($text, LOOKALIKES);
    if (class_exists('Normalizer')) {
        $text = Normalizer::normalize($text, Normalizer::FORM_D) ?: $text;
    }
    $text = preg_replace('/[\x{0300}-\x{036f}\x{200b}-\x{200f}\x{2060}\x{feff}\x{00ad}]/u', '', $text) ?? $text;
    $text = strtr($text, LEET);
    // s h i t / s.h.i.t / s-h-i-t: join single letters separated by spaces or punctuation
    $text = preg_replace_callback('/\b[a-z](?:[\s.\-_*+~]+[a-z]\b){2,}/u', fn($m) => preg_replace('/[^a-z]/', '', $m[0]), $text) ?? $text;
    // shiiiit -> shit
    return preg_replace('/([a-z])\1+/', '$1', $text) ?? $text;
}

function squeeze(string $word): string
{
    return preg_replace('/([a-z])\1+/', '$1', $word) ?? $word;
}

function contains_blocked_words(string $text): bool
{
    $clean = normalise_for_filter($text);
    foreach (BLOCKED_WORDS as $word) {
        // Whole words only (plus endings like -s, -y, -er, -ing), so "Scunthorpe",
        // "Dickens" or "class" are fine.
        if (preg_match('/\b' . preg_quote(squeeze($word), '/') . BLOCKED_ENDINGS . '\b/', $clean)) {
            return true;
        }
    }
    // f*ck, sh*t, c#nt: a word with a symbol standing in for letters
    if (preg_match_all('/\b[a-z]*[*#%][a-z*#%]*\b|\b[a-z]+[*#%]+/u', mb_strtolower($text, 'UTF-8'), $masked)) {
        foreach ($masked[0] as $token) {
            $pattern = '/^' . str_replace(['\*', '\#', '\%'], '.', preg_quote(squeeze($token), '/')) . '$/';
            foreach (BLOCKED_WORDS as $word) {
                if (strlen($token) >= 3 && preg_match($pattern, squeeze($word))) {
                    return true;
                }
            }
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
