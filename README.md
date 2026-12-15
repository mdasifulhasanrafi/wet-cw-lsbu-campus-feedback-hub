# Course Feedback & Suggestion Box

CSI_5_WET Web Technologies, CW2 group project (Theme 5), London South Bank University.

> Demonstration website developed as an educational exercise. Not an official London South Bank University service.

**Live site:** <https://lsbu-fb-wet.wasmer.app>

Students submit anonymous suggestions in eight categories and say **who each one is for** (module team, IT support, library…). They browse the **Topic Wishlist**, filter, sort and search it, give each suggestion one **+1 upvote** or **−1 downvote**, comment, and report posts that break the rules. **Course reps, lecturers and staff sign in**, so their posts and comments carry a verified badge; lecturers and staff can add an **official reply**. Anonymous posts and comments wait in a **review queue** until a moderator approves them. Staff use a **dashboard** to moderate, review suggestions by day, week, month or date range, export CSV, and mark them *Open*, *Planned* or *Done*. Everything updates with `fetch()`, with no page reloads.

Anyone can read the board. To post, vote, comment or report, students enter a **class code** once (shared in class and on Moodle), which keeps people outside the course out.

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

Every line should say `PASS`. Without secrets only the public checks run. For the full run (126 checks: students, course reps, lecturers and staff), give the class code and the three demo accounts' passwords from the report:

```bash
CLASS_TEST_CODE='…' ADMIN_TEST_PASSWORD='…' LECTURER_TEST_PASSWORD='…' REP_TEST_PASSWORD='…' \
  bash test.sh http://localhost:8000
```

Test posts are deleted again at the end. CI makes its own random passwords and class code for its test server. The tests still change `app/data/suggestions.json` (votes, version), so discard that change in GitHub Desktop before you commit.

## Folder structure

```
├── app/                        Everything the site needs (run php -S here)
│   ├── index.html              Topic Wishlist: cards, filters, votes, comments, reports
│   ├── submit.html             Submission form with live validation and "Posting as"
│   ├── about.html              About, moderation, team, attributions
│   ├── admin.html              Sign-in for every role + staff dashboard and review queue
│   ├── index.php               Opens index.html (Wasmer needs it to detect PHP)
│   ├── favicon.svg             Tab icon
│   ├── api.php                 Template entry point: passes requests to api/
│   ├── app.js                  Template example script (not loaded by our pages)
│   ├── api/
│   │   ├── suggestions.php     GET list / POST new
│   │   ├── upvote.php          POST {id, direction?}: +1 or −1, one per voter
│   │   ├── comments.php        GET comments / POST a comment
│   │   ├── report.php          POST {id, reason}
│   │   ├── reply.php           POST official reply (lecturers and staff)
│   │   ├── status.php          POST {id, status}: approve, plan, hide (staff only)
│   │   └── admin.php           Sign-in, class code, review queue, list, export, delete
│   ├── lib/
│   │   ├── storage.php         read_all(), update_locked() with flock, field defaults
│   │   ├── response.php        json_ok(), json_error(), method + body checks
│   │   ├── security.php        email sign-in, class code, voter IDs, CSRF, rate limits, word filter
│   │   ├── users.php           the accounts that can sign in (email, name, role, password hash)
│   │   └── categories.php      categories, topic tags, "For" and "From" lists
│   ├── assets/
│   │   ├── css/styles.css      LSBU-inspired theme on top of Bootstrap
│   │   └── js/
│   │       ├── api.js          fetch() wrappers + error handling
│   │       ├── ui.js           toasts, error modal, card builder
│   │       ├── validate.js     client-side validation rules
│   │       ├── wishlist.js     load, filter, sort, search, render cards
│   │       ├── upvote.js       +1 Upvote / −1 Downvote, locked after one vote
│   │       ├── discussion.js   comments dialog, official reply, report dialog
│   │       ├── session.js      who is signed in (for the navbar and forms)
│   │       ├── join.js         class-code dialog
│   │       ├── admin.js        sign-in, staff dashboard and review queue
│   │       ├── frame-guard.js  stops other sites framing the pages
│   │       ├── mine.js         "Your suggestions": follow your own posts on this device
│   │       └── submit.js       form submit flow
│   ├── data/
│   │   └── suggestions.json    Starting data (sample suggestions)
│   └── schema/
│       └── suggestions.schema.json   JSON schema checked by CI
├── test.sh                     Automatic checks (run locally and in CI)
├── TESTING.md                  Test evidence: tools, results, fixes, attack tests
├── app.yaml                    Wasmer app: name, owner, storage volume
├── wasmer.toml                 Wasmer package (optional token deploy)
├── .github/workflows/ci.yml    CI: checks + optional deploy
└── README.pdf                  Module template guide
```

## How it works

```mermaid
flowchart LR
    subgraph Browser
        P["HTML pages<br>index · submit · about · admin"]
        J["JavaScript<br>api.js · wishlist.js · upvote.js · …"]
    end
    subgraph Server["PHP on Wasmer Edge"]
        E["api/*.php endpoints<br>check method, input, role"]
        L["lib/<br>security · storage · response"]
    end
    D[("suggestions.json<br>on the /storage volume")]
    P --> J
    J -- "fetch() GET / POST JSON" --> E
    E --> L
    L -- "flock LOCK_SH read<br>LOCK_EX write" --> D
    E -- "{ok, data} or {ok:false, error}" --> J
    J -- "update the DOM, no reload" --> P
```

1. The browser loads a page from `app/`.
2. The page's JavaScript calls an endpoint in `api/` with `fetch()`.
3. The endpoint validates the request, then `lib/storage.php` reads or writes the data file under a lock, and the endpoint replies in JSON. The template's `api.php` passes its requests to the same endpoints.
4. The JavaScript updates the page without reloading.

## API

Every response uses the same envelope: `{"ok": true, "data": ...}` or `{"ok": false, "error": "message"}`. Methods that aren't allowed get `405` with an `Allow` header.

| Method + path | Input | Success | Errors |
|---|---|---|---|
| `GET api/suggestions.php` | optional `?category=`, `?audience=`, `?sort=top\|new\|discussed` | `200` approved suggestions only | `400` unknown filter or sort |
| `GET api/suggestions.php?mine=` | up to 20 ids, comma-separated (saved by the browser that posted them) | `200` `[{id, status, upvotes, downvotes, comment_count, reply}]`, never the message text | `400` bad or too many ids |
| `POST api/suggestions.php` | JSON `{category, audience, module_code?, message, tags?, anonymous?}` | `201` the new suggestion (`pending` for students, `open` for signed-in roles) | `400` validation, `401` no class code, `409` duplicate, `422` abusive word, `429` |
| `POST api/upvote.php` | JSON `{id, direction?}` (`up` default, or `down`) | `200` `{id, upvotes, downvotes, my_vote}` | `401` no class code, `404`, `409` already voted, `429` |
| `GET api/comments.php?id=` | | `200` approved comments | `404` |
| `POST api/comments.php` | JSON `{id, message, anonymous?}` | `201` `{comment, pending}` | `400`, `401`, `404`, `422`, `429` |
| `POST api/report.php` | JSON `{id, reason}` (`spam`, `offensive`, `personal`, `wrong-place`, `other`) | `200` `{id, underReview}` | `400`, `401`, `404`, `409` already reported, `429` |
| `POST api/reply.php` | JSON `{id, text}` or `{id, remove: true}`, **lecturers and staff** | `200` `{id, reply}` | `400`, `401`, `404`, `422` |
| `POST api/status.php` | JSON `{id, status}` (`pending`, `open`, `planned`, `done`, `hidden`), **staff only** | `200` `{id, status}` | `400`, `401`, `404` |
| `GET api/admin.php?action=session` | | `200` `{loggedIn, role, roleLabel, name, email, classMember, canTakePart}` | |
| `POST api/admin.php?action=login` | JSON `{email, password}` | `200` `{role, name, email, …}`, sets the sign-in cookie | `400` not an email, `401` wrong email or password (never says which), `429` after 5 wrong tries in 15 min |
| `POST api/admin.php?action=join` | JSON `{code}` | `200`, sets the anonymous class cookie | `401` wrong code, `429` after 10 tries an hour |
| `POST api/admin.php?action=logout` | | `200` | |
| `GET api/admin.php?action=queue` | **staff** | `200` `{posts, comments, reported, spikes}` | `401` |
| `GET api/admin.php?action=list` / `export` | `from`, `to` (YYYY-MM-DD, UK time), `category`, `audience`, `author`, `tag`, `status` (or `reported`), **staff** | `200` `{items, stats}` / CSV | `400`, `401` |
| `POST api/admin.php?action=…` | `delete`, `comment_status`, `comment_delete`, `clear_reports`, `reset_votes`, **staff** | `200` | `400`, `401`, `404` |
| `api.php` | Template entry point: `GET`/`POST` go to `api/suggestions.php`; `?action=upvote`, `status`, `report`, `reply`, `comments` go to the matching endpoint | as above | as above |

Every request that changes data must send the header `X-Requested-With: fetch` (our JavaScript always does), otherwise it gets `403`. When the class code is needed, the error also carries `"code": "class_code"`, and the page asks for it.

A suggestion looks like this:

```json
{
  "id": "s_6755a1c2e9f3b",
  "category": "revision",
  "module_code": "CSI_5_WET",
  "message": "Extra revision session on fetch() and promises before the demo week",
  "tags": [],
  "upvotes": 12,
  "downvotes": 0,
  "created_at": "2026-12-05T15:32:10+00:00",
  "status": "open",
  "author": "student",
  "audience": "module",
  "reports": 0,
  "reply": { "text": "Good idea: extra session in the Week 10 lab.", "role": "lecturer", "at": "2026-12-06T10:00:00+00:00" },
  "comments": [
    { "id": "c_6755a1c2ea003", "author": "rep", "message": "Raised at the staff-student meeting.", "created_at": "2026-12-06T12:00:00+00:00", "status": "visible" }
  ],
  "voters": { "3f9a0c1d2e4b5a6c": { "d": "up", "t": 1765370000 } },
  "reporters": []
}
```

The public API never sends `voters`, `reporters`, `reports` or unapproved comments. `voters` keys are scrambled voter IDs, not people. Records saved by older versions get the missing fields filled in when read (`with_defaults()` in `lib/storage.php`).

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
| `audience` | Required; `module`, `course`, `it`, `library`, `support`, `estates`, `union` or `everyone` (shown as "For") |
| `author` | Set by the server: `student` (anonymous), or the signed-in role `rep`, `lecturer`, `staff` (shown as "From"). Signed-in people may tick *Post anonymously* |
| `tags` | Optional list; only with `general`; known tags only, no repeats, at most 3 |
| `module_code` | Optional; uppercased; must match `^[A-Z]{3}_\d_[A-Z]{2,5}$` (e.g. `CSI_5_WET`) |
| `message` | Required; HTML tags stripped; 10–500 characters |
| `status` | `pending` for students' posts, `open` for signed-in roles; only staff can change it (`open` = approved) |
| comment `message` | Required; tags stripped; 2–300 characters; word filter |
| official reply `text` | 2–500 characters; word filter; lecturers and staff only |
| `id`, `upvotes`, `downvotes`, `reports`, `created_at` | Set by the server only, never trusted from the client |

## Security and data integrity

- **XSS:** the server strips tags from messages and the browser inserts all user text with `textContent`, never `innerHTML`. Error messages that may echo input are escaped with `htmlspecialchars()`.
- **Simultaneous writes:** `update_locked()` holds `flock(LOCK_EX)` for the whole read → change → write cycle, so two votes at the same moment both count.
- **Corrupt data:** if `json_decode` fails, the API returns `500` and never overwrites the file.
- **Moderation:** anonymous posts and comments are `pending` until a staff member approves them, so nothing anonymous appears unchecked. Three reports take an open post back to `pending`.
- **Outsiders:** posting, voting, commenting and reporting need the **class code** (or a sign-in). Entering it gives the browser a random **anonymous voter ID** in an `HttpOnly` cookie signed with the secret key and the current code (changing the code signs everyone out). Only 10 code attempts an hour per connection, so nobody can mint lots of voter IDs.
- **Repeat votes:** the server stores one vote per suggestion per voter ID (scrambled) and refuses a second one with `409`, so clearing the browser doesn't help. Each voter can cast at most 30 votes an hour. The limit counts per voter, not per connection, because a whole class on campus Wi-Fi can share one connection.
- **Vote waves:** the review queue flags any suggestion with 15+ votes in the last hour, and staff can **reset its votes**.
- **Accounts:** staff, lecturers and course reps sign in with their own email and password, checked with `password_verify()` against a hash (never stored in plain text). A wrong email and a wrong password get the same answer and take the same time, so emails can't be guessed. Sign-in sets an `HttpOnly`, `SameSite=Strict` cookie with the account ID, signed with a secret key and valid for 2 hours; the role is looked up from the account each time, never read from the cookie, and editing the cookie breaks the signature. **Signing out revokes every cookie for that account issued before it.** Signed-in people get one vote per account in any browser. 5 wrong passwords in 15 minutes locks sign-in. Course reps can't moderate or reply; lecturers can reply but not moderate.
- **CSRF:** every change must carry `X-Requested-With: fetch`, which other websites can't add to a form post.
- **Spam:** at most 10 suggestions and 10 comments per connection every 10 minutes, **plus site-wide caps** (40 suggestions, 60 comments, 3,000 votes an hour and 20 wrong passwords) that faking the `X-Forwarded-For` header can't dodge (`429`). Behind the host's proxy only the last `X-Forwarded-For` entry (added by the proxy) is trusted. Also a hidden bot-trap field and a duplicate check (`409`). Staff can hide or delete anything that gets through.
- **Abusive words:** a word list in `lib/security.php` blocks common swear words (`422`), including tricks: `sh1t`, `$h!t`, `SHIT`, `s h i t`, `s.h.i.t`, `shiiiit`, `f*ck`, `shitty`, and look-alike letters from other alphabets (`ѕhіt` in Cyrillic). Whole words only, so Scunthorpe, Dickens or "class assessment" are fine.
- **Anonymity:** students' suggestions and comments never store who wrote them. Voter IDs are random, not linked to a name, and stored scrambled. For rate limiting, network addresses are scrambled with the secret key and kept in a separate file, never next to the suggestions.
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
- Comments, report, class-code and reply dialogs are Bootstrap modals with labelled forms and inline errors; vote buttons use `aria-pressed`, and their visible text is their accessible name.
- Verified roles are shown in words ("✓ Course Rep (verified)"), not by colour alone.
- **Your suggestions** (Submit page): the browser remembers the posts it made (localStorage, this device only) and fetches their latest status, so a student can see when a moderator approves their post or staff reply, without giving a name. Status updates are announced with `aria-live`.

Full test results (Accessibility Insights, the W3C validator, the contrast checker and the attack tests) are in [TESTING.md](TESTING.md).

## Sign-in, moderation and the staff dashboard

Open `admin.html` (the **Sign in** link in the navbar) and sign in with a **university email and password**. Each person has their own account in `app/lib/users.php`, and the account decides the role (Staff, Lecturer or Course Rep). There is no sign-up page: accounts are made in advance by the team. Students never sign in; they stay anonymous and only enter the class code.

| Demo account | Role |
|---|---|
| `staff@demo.lsbu.ac.uk` | Staff (moderator) |
| `lecturer@demo.lsbu.ac.uk` | Lecturer |
| `rep@demo.lsbu.ac.uk` | Course Rep |

The passwords and the class code are given to markers in the report; they are not in this README or the code (only their hashes are). Posts, comments and official replies from a signed-in person show their **name** next to the verified role badge.

To add a person, copy a line in `app/lib/users.php`, give it a new `id`, `email`, `name` and `role`, and a hash made with the command below. The file is PHP, so even if a browser asks for it, the server runs it and sends nothing.

| | Student (class code) | Course Rep | Lecturer | Staff |
|---|---|---|---|---|
| Read the Wishlist | ✓ (no code needed) | ✓ | ✓ | ✓ |
| Post, comment | anonymous, after review | verified badge, live at once | verified badge, live at once | verified badge, live at once |
| Vote, report | ✓ | ✓ | ✓ | ✓ |
| Official reply | | | ✓ | ✓ |
| Review queue, dashboard, export | | | | ✓ |

The staff dashboard:

- **Waiting for review:** new suggestions and comments (Approve / Hide / Delete), reported posts (Keep it / Hide), and unusual voting (Reset votes).
- **Period:** Today, This week (from Monday), This month, All time, or a date range (checked: both dates, start before end, nothing in the future). Days follow UK time.
- **Filters:** category, who it is for, who posted it, topic tag, and status (including Waiting for review, Reported and Hidden).
- **Summary:** totals, up/down votes, comments, reports, planned/done, hidden, a bar per category, and the five most upvoted.
- **Table:** change any status, write the official reply, reset votes, or delete with a confirmation.
- **Export CSV:** downloads exactly what the filters show, ready for Excel, with From, For, votes, reports, comments and the official reply.

To change the class code on the live site, or every password for one role, set `CLASS_CODE_HASH`, `ADMIN_PASSWORD_HASH`, `LECTURER_PASSWORD_HASH` or `REP_PASSWORD_HASH` in Wasmer's environment variables (CI does this with random test passwords) to the output of:

```bash
php -r "echo password_hash('the-new-password-or-code', PASSWORD_DEFAULT);"
```

**Known limits (for the report):** accounts are made in advance in a file rather than through sign-up, and there is one shared class code (a real deployment would use LSBU single sign-on); someone who has the class code can still get a new voter ID by clearing the browser, though only 10 times an hour per connection, and staff can see and reset vote waves; the word list is short and English-only.

## CI

`.github/workflows/ci.yml` runs on every push and pull request:

1. `php -l` on every PHP file
2. `app/data/suggestions.json` validated against `app/schema/suggestions.schema.json`
3. `html-validate` on the four pages
4. Starts `php -S` with random passwords and class code, and runs all 126 checks in `test.sh`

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
