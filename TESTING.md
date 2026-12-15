# Testing: Feedback Box

How the Feedback Box was tested, what was found and how each problem was fixed. Test lead: M4.
Everything here can be repeated: the steps are at the end.

## Summary

| Test | Tool | Result |
|---|---|---|
| Accessibility | Accessibility Insights for Web (axe-core) | **0 violations** in 14 page states, phone and desktop |
| HTML validity | W3C Markup Validation Service (Nu Html Checker) | **0 errors** on all 4 pages and `styles.css` |
| Colour contrast | WCAG Color Contrast Checker | **10 of 10** colour pairs at least 4.5:1 |
| Automated API tests | `test.sh` (run by CI on every push) | **126 of 126** pass |
| Attack tests | 82 hand-made attacks against a local copy | 11 issues found, **all fixed**, 0 on re-run |

Six accessibility and validity problems were found by the module's three tools. All six were fixed and re-tested.

## 1. Accessibility Insights for Web

Run with FastPass and the automated checks on every page, at phone width (390 px) and desktop width (1280 px), with each dialog open.

**14 page states in total:** every page, at phone and desktop width, plus each dialog and panel open (How it works, comments, report, class code) and the forms with their errors showing.

| # | Problem found | Fix |
|---|---|---|
| 1 | Vote buttons had an accessible name that didn't match their visible text ("label in name") | The visible text is now the button's whole name, e.g. "+1 Upvote" |
| 2 | The top information strip sat outside any landmark | Put it in an `<aside aria-label="Site information">` |
| 3 | Red outline buttons were too pale on the yellow review-queue background | Darker red `#b02a37` |

## 2. W3C Markup Validation Service

Each page's served HTML was checked at validator.w3.org/nu, and `styles.css` at the CSS validator. CI also runs `html-validate` on all four pages on every push.

| # | Problem found | Fix |
|---|---|---|
| 4 | `aria-labelledby` on the How it works panel, which had no role that allows it | Gave the panel `role="dialog"` |

## 3. Colour contrast

Every text and background pair was checked with the WCAG 2 formula: (lighter + 0.05) ÷ (darker + 0.05). WCAG AA asks for 4.5:1 for normal text.

| Pair | Ratio | Level |
|---|---|---|
| Body text on page | 14.79:1 | AAA |
| Body text on cards | 16.00:1 | AAA |
| White on navy navbar | 16.90:1 | AAA |
| White on top strip | 19.06:1 | AAA |
| Navy on yellow button | 10.83:1 | AAA |
| White on blue (buttons, hero) | 8.21:1 | AAA |
| Blue links on page | 7.59:1 | AAA |
| Log out button | 6.77:1 (was 4.33:1) | AA, fixed (#5) |
| Code text | 6.66:1 (was 4.16:1) | AA, fixed (#6) |
| Grey secondary text | 6.44:1 | AA |

| # | Problem found | Fix |
|---|---|---|
| 5 | Grey Log out button 4.33:1 | Darker grey |
| 6 | Bootstrap's pink `<code>` text 4.16:1 | Darker code colour in `styles.css` |

## 4. Automated tests (`test.sh`)

`test.sh` sends real requests to a running server and checks each status code and reply. CI runs it on every push with random passwords and a random class code. 126 checks cover:

- **Reading:** filters, sorting, unknown values refused, pending posts never public.
- **Posting:** students' posts wait for review; course reps, lecturers and staff post live with their name; validation (length, module code, tags), duplicates (409), abusive words (422), the bot trap, rate limits (429).
- **Voting:** one vote per person, checked on the server (409); +1 and −1; no voting on pending posts.
- **Comments, reports and replies:** moderation of comments, one report per person, three reports send a post back for review, only lecturers and staff reply.
- **Accounts:** email sign-in, wrong or unknown email or password (401), not an email (400), names on posts, sign-out revokes the cookie, forged and edited cookies refused.
- **Class code:** needed to take part; wrong code refused; rate-limited.
- **Your suggestions:** status is shown for your own ids, the message text is never sent, bad or too many ids refused.
- **Staff:** review queue, approve and hide, reset votes, CSV export (formula cells made safe), other roles refused (401).

## 5. Attack tests

82 attacks were run against a copy of the app started like the live site: XSS and PHP injection, malformed JSON and arrays where text is expected, wrong HTTP methods and path traversal, forged and replayed sign-in cookies, rate-limit bypass with a faked `X-Forwarded-For`, 100 votes and 40 posts at the same moment, word-filter tricks, reading hidden content, and CSV formulas.

The first run found 11 issues (faked addresses beat the rate limits, cookies still worked after sign-out, an array cookie caused a PHP error, several word-filter bypasses, clickjacking, untidy warnings). All 11 were fixed and the re-run found none. The most important attacks are now part of `test.sh`, so CI repeats them on every push.

## 6. Devices and browsers

Checked in the browser's device mode at phone (390 px), tablet (768 px) and desktop (1280 px and wider) widths. The navbar collapses below 768 px, cards go from one to three columns, and no page scrolls sideways. Keyboard only: every control can be reached with Tab and used with Enter or Space, focus is always visible, and Esc closes dialogs.

## How to repeat these tests

1. Start the app: `cd app` then `php -S localhost:8000`.
2. Automated tests: in a second terminal, `bash test.sh http://localhost:8000` (see the README for the full run with passwords).
3. Accessibility: install Accessibility Insights for Web in Chrome or Edge, open each page and run **FastPass**.
4. HTML: open each page, View Source, copy it into validator.w3.org/nu (**Validate by Direct Input**).
5. Contrast: enter each text and background colour from `styles.css` into the WCAG Color Contrast Checker.
