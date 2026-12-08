# Course Feedback & Suggestion Box

CSI_5_WET Web Technologies, CW2 group project (Theme 5), London South Bank University.

> Demonstration website developed as an educational exercise.

Students can submit anonymous suggestions (Lecture Feedback, Lab Equipment, Revision Request), browse them on the **Topic Wishlist**, filter and sort them, and **+1 upvote** the ones they agree with. Everything updates with `fetch()`, with no page reloads.

## Tech stack

- HTML5 + Bootstrap 5.3 (CDN)
- Vanilla JavaScript (no frameworks)
- PHP 8 back end
- `data/suggestions.json` for storage (no database), protected by `flock()`

## Run it locally

You need PHP 8 installed (`php -v` to check).

```bash
git clone https://github.com/mdasifulhasanrafi/wet-cw-lsbu-campus-feedback-hub.git
cd wet-cw-lsbu-campus-feedback-hub
php -S localhost:8000
```

Then open <http://localhost:8000> in a browser. No Apache or XAMPP is needed.

> Opening the HTML files directly (or with VS Code Live Server) shows the pages, but the suggestions won't load because the PHP API isn't running. Use `php -S`.

## Folder structure

```
├── index.html              Topic Wishlist: card grid, filters, sort, upvotes
├── submit.html             Submission form with live validation
├── about.html              About, team, attributions
├── assets/
│   ├── css/styles.css
│   └── js/
│       ├── api.js          fetch() wrappers + error handling
│       ├── ui.js           toasts, error modal, card builder
│       ├── validate.js     client-side validation rules
│       ├── wishlist.js     load, filter, sort, render cards
│       ├── upvote.js       +1 button, localStorage repeat-vote guard
│       └── submit.js       form submit flow
├── api/
│   ├── suggestions.php     GET list / POST new
│   └── upvote.php          POST {id}
├── lib/
│   ├── storage.php         read_all(), update_locked() with flock
│   └── response.php        json_ok(), json_error(), method + body checks
├── data/
│   ├── suggestions.json
│   └── .htaccess           blocks direct web access
├── schema/suggestions.schema.json
└── .github/workflows/ci.yml
```

## API

Every response uses the same envelope: `{"ok": true, "data": ...}` or `{"ok": false, "error": "message"}`. Methods that aren't allowed get `405` with an `Allow` header.

| Method + path | Input | Success | Errors |
|---|---|---|---|
| `GET api/suggestions.php` | optional `?category=lecture\|lab\|revision`, `?sort=top\|new` | `200` array of suggestions | `400` unknown category or sort |
| `POST api/suggestions.php` | JSON `{category, module_code?, message}` | `201` the new suggestion | `400` validation failed, `500` storage error |
| `POST api/upvote.php` | JSON `{id}` | `200` `{id, upvotes}` | `400` missing id, `404` unknown id, `500` storage error |

## Validation rules (client and server)

| Field | Rule |
|---|---|
| `category` | Required; one of `lecture`, `lab`, `revision` |
| `module_code` | Optional; uppercased; must match `^[A-Z]{3}_\d_[A-Z]{2,5}$` (e.g. `CSI_5_WET`) |
| `message` | Required; HTML tags stripped; 10–500 characters |
| `id`, `upvotes`, `created_at`, `status` | Set by the server only, never trusted from the client |

## Security and data integrity

- **XSS:** the server strips tags from messages and the browser inserts every piece of user text with `textContent`, never `innerHTML`. Error messages that may echo input are escaped with `htmlspecialchars()`. JSON output uses `JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_QUOT | JSON_HEX_APOS`.
- **Simultaneous writes:** `update_locked()` holds `flock(LOCK_EX)` for the whole read → change → write cycle, so two votes at the same moment both count.
- **Corrupt data:** if `json_decode` fails, the API returns `500` and never overwrites the file.
- **Repeat votes:** voted IDs are saved in `localStorage`, and the button locks after one vote.

## Testing

CI runs on every push and pull request (`.github/workflows/ci.yml`):

1. `php -l` on every PHP file
2. `data/suggestions.json` validated against `schema/suggestions.schema.json`
3. `html-validate` on the three pages
4. Smoke test: starts `php -S` and checks the status code of every endpoint

Manual test checklist:

- [ ] Message under 10 characters shows an inline error and nothing is sent
- [ ] Wrong module code (e.g. `wet101`) is rejected
- [ ] A valid submission appears without a reload and a toast confirms it
- [ ] Filter buttons and sort dropdown change the cards without a reload
- [ ] Upvote increases the count once and the button locks, even after refreshing
- [ ] Navbar collapses into a hamburger on a phone-sized screen
- [ ] The whole site can be used with the keyboard only (Tab, Enter, Space)

## Team

| Member | Responsibility |
|---|---|
| M1 | Back end (PHP API, storage, CI), `api.js`, upvote and submit logic |
| M2 | Pages, layout, styling, accessibility, toasts and modal |
| M3 | Validation, filter and sort, README |
| M4 | Report, references, presentation |

Student numbers are listed in the report.

## Attributions

- [Bootstrap 5.3](https://getbootstrap.com/), MIT licence.
- AI assistance was used for parts of the code; every use is recorded in the team's AI usage log.
