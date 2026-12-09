# Course Feedback & Suggestion Box

CSI_5_WET Web Technologies, CW2 group project (Theme 5), London South Bank University.

> Demonstration website developed as an educational exercise. Not an official London South Bank University service.

**Live site:** <https://wet-cw-lsbu-campus-feedback-hub.wasmer.app>

Students can submit anonymous suggestions in eight categories, browse them on the **Topic Wishlist**, filter, sort and search them, and **+1 upvote** the ones they agree with. Staff log in to a **dashboard** to review suggestions by day, week, month or date range, export them as CSV, mark them *Open*, *Planned* or *Done*, and hide or delete spam. Everything updates with `fetch()`, with no page reloads.

Built on the module's PHP app template (see `README.pdf`): everything the site needs is in `app/`, checks are in `test.sh`, and Wasmer Edge hosts it.

## Tech stack

- HTML5 + Bootstrap 5.3 (CDN), Source Sans 3 (Google Fonts)
- Vanilla JavaScript (no frameworks)
- PHP 8 back end, no database
- `app/data/suggestions.json` for storage, written under `flock(LOCK_EX)`

## Run it locally

You need PHP 8.0 or later (`php -v` to check). On Windows: `winget install PHP.PHP.8.3`, then open a new terminal.

```bash
git clone https://github.com/mdasifulhasanrafi/wet-cw-lsbu-campus-feedback-hub.git
cd wet-cw-lsbu-campus-feedback-hub/app
php -S localhost:8000
```

Open <http://localhost:8000>. Press Ctrl+C to stop.

> Use `php -S`, not Apache/WAMP/MAMP (Apache could let visitors download the data folder), and not VS Code Live Server or double-clicking the HTML (the PHP API won't run, so no suggestions load).

## Test it

Keep the server running. In a second terminal, in the project folder (Git Bash on Windows):

```bash
bash test.sh http://localhost:8000
```

Every line should say `PASS`. To include the staff checks, give the password:

```bash
ADMIN_TEST_PASSWORD='the-password' bash test.sh http://localhost:8000
```

With the password, the test suggestion is deleted again at the end. CI makes a throwaway password for its own test server. The tests add one suggestion and one upvote, so discard the change to `app/data/suggestions.json` in GitHub Desktop before you commit.

## Folder structure

```
├── app/                        Everything the site needs (run php -S here)
│   ├── index.html              Topic Wishlist: card grid, filters, sort, upvotes
│   ├── submit.html             Submission form with live validation
│   ├── about.html              About, team, attributions
│   ├── admin.html              Staff dashboard (login, periods, stats, table, CSV export)
│   ├── index.php               Opens index.html (Wasmer needs it to detect PHP)
│   ├── favicon.svg             Tab icon
│   ├── api.php                 Template entry point: passes requests to api/
│   ├── app.js                  Template example script (not loaded by our pages)
│   ├── api/
│   │   ├── suggestions.php     GET list / POST new
│   │   ├── upvote.php          POST {id}
│   │   ├── status.php          POST {id, status} (staff only)
│   │   └── admin.php           Staff login, list, export, delete
│   ├── lib/
│   │   ├── storage.php         read_all(), update_locked() with flock
│   │   ├── response.php        json_ok(), json_error(), method + body checks
│   │   ├── security.php        staff login cookie, CSRF check, rate limits, word filter
│   │   └── categories.php      the category and topic-tag lists
│   ├── assets/
│   │   ├── css/styles.css      LSBU-inspired theme on top of Bootstrap
│   │   └── js/
│   │       ├── api.js          fetch() wrappers + error handling
│   │       ├── ui.js           toasts, error modal, card builder
│   │       ├── validate.js     client-side validation rules
│   │       ├── wishlist.js     load, filter, sort, search, render cards
│   │       ├── upvote.js       +1 button, localStorage repeat-vote guard
│   │       ├── admin.js        staff dashboard
│   │       ├── frame-guard.js  stops other sites framing the pages
│   │       └── submit.js       form submit flow
│   ├── data/
│   │   └── suggestions.json    Starting data (sample suggestions)
│   └── schema/
│       └── suggestions.schema.json   JSON schema checked by CI
├── test.sh                     Automatic checks (run locally and in CI)
├── app.yaml                    Wasmer app: name, owner, storage volume
├── wasmer.toml                 Wasmer package (optional token deploy)
├── .github/workflows/ci.yml    CI: checks + optional deploy
└── README.pdf                  Module template guide
```

## How it works

1. The browser loads a page from `app/`.
2. The page's JavaScript calls `api/suggestions.php` or `api/upvote.php` with `fetch()`.
3. The endpoint validates the request, then `lib/storage.php` reads or writes the data file under a lock, and the endpoint replies in JSON. The template's `api.php` passes its requests to the same endpoints.
4. The JavaScript updates the page without reloading.

## API

Every response uses the same envelope: `{"ok": true, "data": ...}` or `{"ok": false, "error": "message"}`. Methods that aren't allowed get `405` with an `Allow` header.

| Method + path | Input | Success | Errors |
|---|---|---|---|
| `GET api/suggestions.php` | optional `?category=lecture\|lab\|revision`, `?sort=top\|new` | `200` array of suggestions | `400` unknown category or sort |
| `POST api/suggestions.php` | JSON `{category, module_code?, message}` | `201` the new suggestion | `400` validation failed, `500` storage error |
| `POST api/upvote.php` | JSON `{id}` | `200` `{id, upvotes}` | `400` missing id, `404` unknown id, `500` storage error |
| `POST api/status.php` | JSON `{id, status}` (`open`, `planned`, `done`, `hidden`), **staff only** | `200` `{id, status}` | `400` invalid status, `401` not logged in, `404` unknown id |
| `GET api/admin.php?action=session` | | `200` `{loggedIn}` | |
| `POST api/admin.php?action=login` | JSON `{password}` | `200`, sets the staff cookie | `401` wrong password, `429` after 5 wrong tries in 15 min |
| `POST api/admin.php?action=logout` | | `200` | |
| `GET api/admin.php?action=list` | `from`, `to` (YYYY-MM-DD, UK time), `category`, `status` | `200` `{items, stats}` | `400` bad dates or filters, `401` |
| `GET api/admin.php?action=export` | same filters | `200` CSV download | `400`, `401` |
| `POST api/admin.php?action=delete` | JSON `{id}` | `200` | `401`, `404` |
| `api.php` | Template entry point: `GET`/`POST` go to `api/suggestions.php`, `?action=upvote` to `api/upvote.php`, `?action=status` to `api/status.php` | as above | as above |

Every request that changes data must send the header `X-Requested-With: fetch` (our JavaScript always does), otherwise it gets `403`. Posting can also return `409` (duplicate), `422` (abusive word) or `429` (too many posts).

A suggestion looks like this:

```json
{
  "id": "s_6755a1c2e9f3b",
  "category": "revision",
  "module_code": "CSI_5_WET",
  "message": "Extra revision session on fetch() and promises before the demo week",
  "upvotes": 12,
  "created_at": "2026-12-05T15:32:10+00:00",
  "status": "open"
}
```

## Categories and topic tags

| Key | Category |
|---|---|
| `lecture` | Lecture Feedback (required by the brief) |
| `lab` | Lab Equipment (required by the brief) |
| `revision` | Revision Request (required by the brief) |
| `assessment` | Assessment & Deadlines |
| `online` | Moodle & Online Learning |
| `timetable` | Timetable & Rooms |
| `support` | Support & Wellbeing |
| `general` | General / Other |

Choosing **General / Other** shows up to three optional **topic tags**:

- **Campus & facilities:** Library, Study spaces, Wi-Fi & IT, Printing, Catering & food, Accessibility, Safety & security
- **Student life:** Clubs & societies, Students' Union, Events, Travel & transport
- **Course & career:** Placements & careers, Communication from staff, Course organisation, Feedback on this site

Tags appear on the card, are searchable on the Wishlist, can be filtered on the staff dashboard (with a *Top topic tags* count), and are exported as a CSV column. The lists live in `lib/categories.php` (PHP) and `assets/js/ui.js` (JavaScript); keep them in step.

## Validation rules (client and server)

| Field | Rule |
|---|---|
| `category` | Required; one of the eight keys above |
| `tags` | Optional list; only with `general`; known tags only, no repeats, at most 3 |
| `module_code` | Optional; uppercased; must match `^[A-Z]{3}_\d_[A-Z]{2,5}$` (e.g. `CSI_5_WET`) |
| `message` | Required; HTML tags stripped; 10–500 characters |
| `status` | `open` when created; only staff can change it, to `open`, `planned`, `done` or `hidden` (hidden = off the public Wishlist) |
| `id`, `upvotes`, `created_at` | Set by the server only, never trusted from the client |

## Security and data integrity

- **XSS:** the server strips tags from messages and the browser inserts all user text with `textContent`, never `innerHTML`. Error messages that may echo input are escaped with `htmlspecialchars()`.
- **Simultaneous writes:** `update_locked()` holds `flock(LOCK_EX)` for the whole read → change → write cycle, so two votes at the same moment both count.
- **Corrupt data:** if `json_decode` fails, the API returns `500` and never overwrites the file.
- **Repeat votes:** voted IDs are saved in `localStorage`, and the button locks after one vote.
- **Staff login:** the password is checked with `password_verify()` against a hash (never stored in plain text). A successful login sets an `HttpOnly`, `SameSite=Strict` cookie signed with a secret key, valid for 2 hours. **Logging out revokes every cookie issued before it**, so a copied cookie is useless afterwards. 5 wrong passwords in 15 minutes locks the login.
- **CSRF:** every change must carry `X-Requested-With: fetch`, which other websites can't add to a form post.
- **Spam:** at most 10 suggestions and 60 votes per connection every 10 minutes, **plus site-wide caps** (40 suggestions, 600 votes and 20 wrong passwords) that faking the `X-Forwarded-For` header can't dodge (`429`). Behind the host's proxy only the last `X-Forwarded-For` entry (added by the proxy) is trusted. Also a hidden bot-trap field and a duplicate check (`409`). Staff can hide or delete anything that gets through.
- **Abusive words:** a word list in `lib/security.php` blocks common swear words (`422`), including tricks: `sh1t`, `$h!t`, `SHIT`, `s h i t`, `s.h.i.t`, `shiiiit`, `f*ck`, `shitty`, and look-alike letters from other alphabets (`ѕhіt` in Cyrillic). Whole words only, so Scunthorpe, Dickens or "class assessment" are fine.
- **Anonymity:** suggestions never store who wrote them. For rate limiting, network addresses are scrambled with the secret key and kept for 10 minutes in a separate file, never next to the suggestions.
- **Request size:** bodies over 10 KB are refused with `413` before they are read, so nobody can tie up the server with huge uploads.
- **Content Security Policy:** every page tells the browser to run scripts only from this site and the Bootstrap CDN (no inline scripts), and to load styles and fonts only from this site, the CDN and Google Fonts. Even if injected code got onto a page, the browser would refuse to run it. API replies carry `default-src 'none'` so they can never act as a page.
- **Subresource Integrity:** the Bootstrap CSS and JS links carry a `sha384` fingerprint, so the browser refuses them if the CDN ever serves altered files. (`connect-src` also allows the CDN only so DevTools can fetch Bootstrap's source maps.)
- **Clickjacking:** `assets/js/frame-guard.js` loads first on every page; if another site puts the page in a frame, it hides itself and tries to break out.
- **Malformed input:** arrays, objects or numbers where text is expected (in JSON, the address bar or cookies) are refused with `400`/`401`, never a PHP error.
- **CSV export:** cells starting with `=`, `+`, `-` or `@` get a leading `'`, so a spreadsheet can't run them as formulas.

## Penetration test

The team ran 82 attacks against a copy of the app started like the live site: XSS and PHP injection, malformed JSON and type confusion, HTTP methods and path traversal, forged and replayed login cookies, rate-limit bypass with faked `X-Forwarded-For`, 100 simultaneous votes and 40 simultaneous posts, abusive-word tricks, hidden-content access and CSV formulas. The first run found 11 issues (faked addresses beat the rate limits, cookies survived logout, an array cookie caused a PHP error, several filter bypasses, clickjacking, untidy warnings). All were fixed, and the re-run found 0. The most important attacks are now part of `test.sh`, so CI repeats them on every push.

## Accessibility and feedback

- Semantic `header`, `nav`, `main`, `section`, `form` and `footer`, a skip link, and a label on every control.
- Four kinds of accessible feedback: inline form errors (`aria-invalid` + `.invalid-feedback`), a success toast (`role="status"`), an error modal (`role="alertdialog"`), and a load-error alert (`role="alert"`) with a *Try again* button.
- An off-canvas **How it works** panel, opened from the navbar, explains the board and privacy; it closes with Esc.
- Filter buttons use `aria-pressed`; the result count is announced with `aria-live`.

## Staff dashboard

Open `admin.html` (the **Staff login** link in every footer). The password is given to markers in the report; it is not in this README.

- **Period:** Today, This week (from Monday), This month, All time, or a date range (checked: both dates, start before end, nothing in the future). Days follow UK time.
- **Filters:** category and status, including Hidden.
- **Summary:** totals, planned/done, hidden, a bar per category, and the five most upvoted.
- **Table:** change any status, or delete with a confirmation.
- **Export CSV:** downloads exactly what the filters show, ready for Excel.

To change the password on the live site, set `ADMIN_PASSWORD_HASH` in Wasmer's environment variables to the output of:

```bash
php -r "echo password_hash('your-new-password', PASSWORD_DEFAULT);"
```

**Known limits (for the report):** one shared staff password rather than individual accounts; the rate limit counts per network address, so a whole class on the same Wi-Fi shares one allowance (which is why the vote limit is generous); the word list is short and English-only.

## CI

`.github/workflows/ci.yml` runs on every push and pull request:

1. `php -l` on every PHP file
2. `app/data/suggestions.json` validated against `app/schema/suggestions.schema.json`
3. `html-validate` on the three pages
4. Starts `php -S` and runs `test.sh`

A second job deploys to Wasmer only if a `WASMER_TOKEN` secret is set; otherwise it's skipped.

## Deployment (Wasmer Edge)

The site was imported from GitHub into Wasmer with the **php** preset, PHP 8.3 (32-bit), and no start, build or install commands. Every push to `main` deploys automatically.

- `app.yaml` mounts a **storage volume** at `/storage` and sets `DATA_FILE=/storage/suggestions.json`.
- On first run, `lib/storage.php` copies the starting data from `app/data/suggestions.json` to the volume. After that, live data stays on the volume, so editing `app/data/suggestions.json` no longer changes the live site.
- Locally, `DATA_FILE` isn't set, so the app reads and writes `app/data/suggestions.json`.

## Team

| Member | Responsibility |
|---|---|
| M1 | Back end (PHP API, storage, CI, deployment), `api.js`, upvote and submit logic |
| M2 | Pages, layout, styling, accessibility, toasts and modal |
| M3 | Validation, filter and sort, README, tests |
| M4 | Report, references, presentation |

Student numbers are listed in the report and on the About page.

## Attributions

- Module two-page PHP app template (CSI_5_WET), which this project's structure, `test.sh`, `app.yaml`, `wasmer.toml` and CI deploy job are based on.
- [Bootstrap 5.3](https://getbootstrap.com/), MIT licence.
- [Source Sans 3](https://fonts.google.com/specimen/Source+Sans+3), SIL Open Font License.
- AI assistance was used for parts of the code; every use is recorded in the team's AI usage log.
