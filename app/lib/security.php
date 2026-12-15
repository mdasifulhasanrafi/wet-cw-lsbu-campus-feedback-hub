<?php
/**
 * lib/security.php — staff login, rate limiting and content checks.
 *
 *   current_user() / current_role()  sign-in for staff, lecturers and course reps (accounts in lib/users.php,
 *                                    signed cookie, no database)
 *   require_role()                   refuse unless signed in with one of these roles
 *   is_admin() / require_admin()     staff only (moderators)
 *   require_fetch_header()           blocks cross-site form posts (CSRF)
 *   class code + participant_key()   keeps outsiders out; one anonymous voter ID per browser
 *   rate_limited() / record_hit()    limits how often one connection (or voter) can post, vote or log in
 *   contains_blocked_words()         abusive-word filter
 *   normalise_message()              used to spot duplicate suggestions
 *
 * Needs lib/storage.php first (for DATA_FILE).
 */

declare(strict_types=1);

// ----- Secret key -----
// A random key, made once and kept next to the data file (on the Wasmer volume when live).
// It signs the sign-in cookie and scrambles network addresses for rate limiting.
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

// ----- Sign-in for staff, lecturers and course reps -----
// Each person has their own account in lib/users.php: email, name, role and a password hash.
// Passwords are never stored, only their hashes. On the host, a role's hash can be replaced
// (CI does this with random test passwords). Make a hash with:
//   php -r "echo password_hash('your-new-password', PASSWORD_DEFAULT);" ):
//   ADMIN_PASSWORD_HASH     staff accounts: moderate, reply, export
//   LECTURER_PASSWORD_HASH  lecturer accounts: verified posts and comments, official replies
//   REP_PASSWORD_HASH       course rep accounts: verified posts and comments
const ROLE_HASH_ENV = ['staff' => 'ADMIN_PASSWORD_HASH', 'lecturer' => 'LECTURER_PASSWORD_HASH', 'rep' => 'REP_PASSWORD_HASH'];
const ADMIN_COOKIE = 'fb_admin';
const ADMIN_SESSION_SECONDS = 2 * 60 * 60; // 2 hours
// Checked against when the email is unknown, so a wrong email takes as long as a wrong password
const DUMMY_HASH = '$2y$10$BsF8BKlnPdvLtby.ygzaNOqARI9R7aMWt8ziPpOQ/0xyjKJd9KtYG';

/** Every account, keyed by id. */
function users(): array
{
    static $users = null;
    if ($users === null) {
        $users = [];
        foreach (require __DIR__ . '/users.php' as $u) {
            if (isset(ROLE_HASH_ENV[$u['role']]) && preg_match('/^[a-z0-9-]+$/', $u['id'])) {
                $u['email'] = strtolower($u['email']);
                $users[$u['id']] = $u;
            }
        }
    }
    return $users;
}

function user_by_email(string $email): ?array
{
    $email = strtolower(trim($email));
    foreach (users() as $u) {
        if (hash_equals($u['email'], $email)) {
            return $u;
        }
    }
    return null;
}

/** The account for this email and password, or null. */
function check_login(string $email, string $password): ?array
{
    $user = user_by_email($email);
    $hash = $user !== null ? (getenv(ROLE_HASH_ENV[$user['role']]) ?: $user['hash']) : DUMMY_HASH;
    $ok = password_verify($password, $hash);
    return ($ok && $user !== null) ? $user : null;
}

// Cookie value = user id . expiry . issued-at (milliseconds) . signature.
// Only the server can make the signature, so the cookie can't be forged or edited
// (changing "u-rep" to "u-staff" breaks the signature). The role is looked up from
// the account each time, never taken from the cookie.
function login_signature(string $userId, string $expires, string $issued): string
{
    return hash_hmac('sha256', 'login|' . $userId . '|' . $expires . '|' . $issued, app_secret());
}

// Signing out records the time for that account. Any cookie for it issued before then
// stops working, so a copied cookie is useless after sign-out.
function logout_file(string $userId): string
{
    return dirname(DATA_FILE) . '/logout-' . $userId . '.txt';
}

function last_logout_ms(string $userId): int
{
    $raw = @file_get_contents(logout_file($userId));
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

function set_login_cookie(array $user): void
{
    $expires = (string)(time() + ADMIN_SESSION_SECONDS);
    $issued = now_ms();
    setcookie(ADMIN_COOKIE, $user['id'] . '.' . $expires . '.' . $issued . '.' . login_signature($user['id'], $expires, $issued), [
        'expires' => (int)$expires,
        'path' => '/',
        'httponly' => true,      // JavaScript can't read it
        'samesite' => 'Strict',  // not sent from other sites
        'secure' => is_https(),
    ]);
}

function clear_login_cookie(): void
{
    $user = current_user();
    if ($user !== null) {
        @file_put_contents(logout_file($user['id']), now_ms(), LOCK_EX); // revoke this account's cookies issued so far
    }
    setcookie(ADMIN_COOKIE, '', ['expires' => time() - 3600, 'path' => '/', 'httponly' => true, 'samesite' => 'Strict']);
}

/** The signed-in account (id, email, name, role), or null if there is no valid cookie. */
function current_user(): ?array
{
    $cookie = $_COOKIE[ADMIN_COOKIE] ?? '';
    if (!is_string($cookie)) {
        return null; // e.g. fb_admin[]=x arrives as an array
    }
    $parts = explode('.', $cookie);
    if (count($parts) !== 4 || !isset(users()[$parts[0]]) || !ctype_digit($parts[1]) || !ctype_digit($parts[2])) {
        return null;
    }
    [$userId, $expires, $issued, $signature] = $parts;
    if ((int)$expires < time() || (int)$issued <= last_logout_ms($userId)) {
        return null; // expired, or issued before that account last signed out
    }
    if (!hash_equals(login_signature($userId, $expires, $issued), $signature)) {
        return null;
    }
    return users()[$userId];
}

/** 'staff', 'lecturer', 'rep', or null when not signed in. */
function current_role(): ?string
{
    return current_user()['role'] ?? null;
}

function is_admin(): bool
{
    return current_role() === 'staff';
}

function require_admin(): void
{
    if (!is_admin()) {
        json_error('Please log in as staff', 401);
    }
}

/** Refuse unless signed in with one of $roles. */
function require_role(array $roles): string
{
    $role = current_role();
    if ($role === null || !in_array($role, $roles, true)) {
        json_error('Please sign in as ' . implode(' or ', array_map(fn($r) => AUTHOR_LABELS[$r] ?? $r, $roles)), 401);
    }
    return $role;
}

/** Who is writing: a verified role, or an anonymous student. */
function author_role(): string
{
    return current_role() ?? 'student';
}

/** The signed-in person's name, or null for an anonymous student. */
function author_name(): ?string
{
    return current_user()['name'] ?? null;
}

// ----- Class code: keeps people from outside the course out -----
// Anyone can READ the Wishlist. To post, vote, comment or report, students enter a class code
// once (shared in class or on Moodle). The browser then gets an anonymous voter ID in a signed
// cookie: no name, no email. The server remembers one vote per suggestion per voter ID, so
// clearing the browser doesn't give a second vote, and new voter IDs are rate limited.
// Change the code with CLASS_CODE_HASH (the demo code is in the team's report). Changing it signs every
// browser out of the class at once, because the old code is part of each cookie's signature.
const DEFAULT_CLASS_CODE_HASH = '$2y$10$4gUhqMkTLtskw58fB4t.5eVf.d4BhB6yWM5k3HflAMTrlyIY54qRC';
const CLASS_COOKIE = 'fb_class';
const CLASS_SESSION_SECONDS = 120 * 24 * 60 * 60;   // about a semester

function class_code_hash(): string
{
    return getenv('CLASS_CODE_HASH') ?: DEFAULT_CLASS_CODE_HASH;
}

function check_class_code(string $code): bool
{
    return password_verify(trim($code), class_code_hash());
}

function class_signature(string $voter, string $expires): string
{
    return hash_hmac('sha256', 'class|' . $voter . '|' . $expires . '|' . class_code_hash(), app_secret());
}

function set_class_cookie(): void
{
    $voter = bin2hex(random_bytes(12));
    $expires = (string)(time() + CLASS_SESSION_SECONDS);
    setcookie(CLASS_COOKIE, $voter . '.' . $expires . '.' . class_signature($voter, $expires), [
        'expires' => (int)$expires,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Strict',
        'secure' => is_https(),
    ]);
}

/** The anonymous voter ID from a valid class cookie, or null. */
function class_voter(): ?string
{
    $cookie = $_COOKIE[CLASS_COOKIE] ?? '';
    if (!is_string($cookie)) {
        return null;
    }
    $parts = explode('.', $cookie);
    if (count($parts) !== 3 || !ctype_xdigit($parts[0]) || strlen($parts[0]) !== 24 || !ctype_digit($parts[1])) {
        return null;
    }
    [$voter, $expires, $signature] = $parts;
    if ((int)$expires < time() || !hash_equals(class_signature($voter, $expires), $signature)) {
        return null;
    }
    return $voter;
}

/**
 * Who is taking part, as a key for "one vote each": a class member's voter ID,
 * or a signed-in account (one vote per person, in any browser). Null for visitors who have neither.
 */
function participant_key(): ?string
{
    $voter = class_voter();
    if ($voter !== null) {
        return 'c:' . $voter;
    }
    $user = current_user();
    return $user !== null ? 'u:' . $user['id'] : null;
}

/** Refuse visitors without the class code or a sign-in (401, code "class_code"). */
function require_participant(): string
{
    $key = participant_key();
    if ($key === null) {
        json_error('Please enter your class code first. It is shared in class and on Moodle.', 401, 'class_code');
    }
    return $key;
}

/** A short scrambled form of a participant key, safe to store next to the votes. */
function voter_hash(string $key): string
{
    return substr(hash_hmac('sha256', 'voter|' . $key, app_secret()), 0, 16);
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
    'vote'  => 3000, // votes per hour, whole site
    'join'  => 300,  // class-code attempts per hour, whole site
    'login' => 20,   // wrong passwords per 15 minutes, whole site
    'comment' => 60, // new comments per 10 minutes, whole site
    'report' => 200, // reports per 10 minutes, whole site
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

function rate_limited(string $bucket, int $max, int $window, ?string $key = null): bool
{
    $key = $key ?? client_key();
    $globalMax = GLOBAL_LIMITS[$bucket] ?? PHP_INT_MAX;
    return (bool)with_ratelimit_file(function (array &$data) use ($bucket, $key, $max, $window, $globalMax) {
        return recent_hits($data, $bucket, $key, $window) >= $max
            || recent_hits($data, $bucket, '*all*', $window) >= $globalMax;
    });
}

function record_hit(string $bucket, int $window, ?string $key = null): void
{
    $key = $key ?? client_key();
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

/**
 * Check a piece of text someone typed (a suggestion, comment or reply):
 * HTML tags removed, length between $min and $max, no blocked words.
 * Returns the clean text, or sends 400 / 422.
 */
function clean_user_text($value, int $min, int $max, string $what): string
{
    if (!is_string($value)) {
        json_error($what . ' is required', 400);
    }
    $text = trim(strip_tags($value));
    $len = text_length($text);
    if ($len < $min || $len > $max) {
        json_error($what . ' must be between ' . $min . ' and ' . $max . ' characters', 400);
    }
    if (contains_blocked_words($text)) {
        json_error('Please keep it respectful: your ' . strtolower($what) . ' contains a word that is not allowed.', 422);
    }
    return $text;
}

/** The "website" field is hidden from people, so only bots fill it in. */
function refuse_bots(array $body): void
{
    if (isset($body['website']) && (!is_string($body['website']) || !empty(trim($body['website'])))) {
        json_error('Your post could not be accepted.', 400);
    }
}
