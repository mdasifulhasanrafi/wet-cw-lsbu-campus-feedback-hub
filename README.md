# Course Feedback & Suggestion Box

CSI_5_WET Web Technologies, CW2 group project (Theme 5), London South Bank University.

> Demonstration website developed as an educational exercise. Not an official London South Bank University service.

**Live site:** <https://wet-cw-lsbu-campus-feedback-hub.wasmer.app>

Students can submit anonymous suggestions (Lecture Feedback, Lab Equipment, Revision Request), browse them on the **Topic Wishlist**, filter, sort and search them, and **+1 upvote** the ones they agree with. In **Staff view** a suggestion can be marked *Open*, *Planned* or *Done*. Everything updates with `fetch()`, with no page reloads.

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

Every line should say `PASS` (22 checks). The tests add one suggestion and one upvote, so discard the change to `app/data/suggestions.json` in GitHub Desktop before you commit.

## Folder structure

```
├── app/                        Everything the site needs (run php -S here)
│   ├── index.html              Topic Wishlist: card grid, filters, sort, upvotes
│   ├── submit.html             Submission form with live validation
│   ├── about.html              About, team, attributions
│   ├── index.php               Opens index.html (Wasmer needs it to detect PHP)
│   ├── api.php                 Template entry point: passes requests to api/
│   ├── app.js                  Template example script (not loaded by our pages)
│   ├── api/
│   │   ├── suggestions.php     GET list / POST new
│   │   ├── upvote.php          POST {id}
│   │   └── status.php          POST {id, status}
│   ├── lib/
│   │   ├── storage.php         read_all(), update_locked() with flock
│   │   └── response.php        json_ok(), json_error(), method + body checks
│   ├── assets/
│   │   ├── css/styles.css      LSBU-inspired theme on top of Bootstrap
│   │   └── js/
│   │       ├── api.js          fetch() wrappers + error handling
│   │       ├── ui.js           toasts, error modal, card builder
│   │       ├── validate.js     client-side validation rules
│   │       ├── wishlist.js     load, filter, sort, search, render cards
│   │       ├── upvote.js       +1 button, localStorage repeat-vote guard
│   │       ├── status.js       Staff view: Open / Planned / Done buttons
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
| `POST api/status.php` | JSON `{id, status}` (`open`, `planned`, `done`) | `200` `{id, status}` | `400` invalid status, `404` unknown id, `500` storage error |
| `api.php` | Template entry point: `GET`/`POST` go to `api/suggestions.php`, `?action=upvote` to `api/upvote.php`, `?action=status` to `api/status.php` | as above | as above |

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

## Validation rules (client and server)

| Field | Rule |
|---|---|
| `category` | Required; one of `lecture`, `lab`, `revision` |
| `module_code` | Optional; uppercased; must match `^[A-Z]{3}_\d_[A-Z]{2,5}$` (e.g. `CSI_5_WET`) |
| `message` | Required; HTML tags stripped; 10–500 characters |
| `status` | `open` when created; only `api/status.php` can change it, to `open`, `planned` or `done` |
| `id`, `upvotes`, `created_at` | Set by the server only, never trusted from the client |

## Security and data integrity

- **XSS:** the server strips tags from messages and the browser inserts all user text with `textContent`, never `innerHTML`. Error messages that may echo input are escaped with `htmlspecialchars()`.
- **Simultaneous writes:** `update_locked()` holds `flock(LOCK_EX)` for the whole read → change → write cycle, so two votes at the same moment both count.
- **Corrupt data:** if `json_decode` fails, the API returns `500` and never overwrites the file.
- **Repeat votes:** voted IDs are saved in `localStorage`, and the button locks after one vote.

## Accessibility and feedback

- Semantic `header`, `nav`, `main`, `section`, `form` and `footer`, a skip link, and a label on every control.
- Four kinds of accessible feedback: inline form errors (`aria-invalid` + `.invalid-feedback`), a success toast (`role="status"`), an error modal (`role="alertdialog"`), and a load-error alert (`role="alert"`) with a *Try again* button.
- An off-canvas **How it works** panel, opened from the navbar, explains the board and privacy; it closes with Esc.
- Filter buttons use `aria-pressed`; the result count is announced with `aria-live`.

**Staff view** is a demonstration feature with no login: anyone can turn it on. A real version would need staff accounts.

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
