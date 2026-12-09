#!/usr/bin/env bash
# Quick checks that the app works. Start the app first, then run:
#   bash test.sh http://localhost:8000
# The same script runs on GitHub before every deployment.
#
# Staff checks need the staff password:
#   ADMIN_TEST_PASSWORD='the-password' bash test.sh http://localhost:8000
# Without it they are skipped. With it, the test suggestion is deleted again at the end.

# Address to test: the first argument, or localhost if none is given.
BASE="${1:-http://localhost:8000}"
# Becomes 1 if any check fails.
failed=0
COOKIES=$(mktemp)
trap 'rm -f "$COOKIES"' EXIT

check() { # description, expected status, curl arguments...
    local name="$1" want="$2"; shift 2
    local got
    # Ask for the page and keep only the status code.
    got=$(curl -s -o /dev/null -w '%{http_code}' -b "$COOKIES" -c "$COOKIES" "$@")
    if [ "$got" = "$want" ]; then echo "PASS  $name"; else echo "FAIL  $name (got $got, wanted $want)"; failed=1; fi
}

# Our JavaScript sends X-Requested-With: fetch with every change. The API refuses changes without it.
JSON=(-H "Content-Type: application/json" -H "X-Requested-With: fetch")
UNIQUE="Automated test suggestion $(date +%s)$RANDOM"

# Pages
check "wishlist page"               200 "$BASE/"
check "submit page"                 200 "$BASE/submit.html"
check "about page"                  200 "$BASE/about.html"
check "staff page"                  200 "$BASE/admin.html"

# GET: list, filter, sort
check "list suggestions"            200 "$BASE/api/suggestions.php"
check "filter and sort"             200 "$BASE/api/suggestions.php?category=lab&sort=top"
check "reject unknown category"     400 "$BASE/api/suggestions.php?category=nope"

# POST: add a suggestion (server-side validation and protection)
NEW=$(curl -s -X POST "${JSON[@]}" -d "{\"category\":\"lab\",\"message\":\"$UNIQUE\"}" "$BASE/api/suggestions.php")
if echo "$NEW" | grep -q '"ok":true'; then echo "PASS  add a suggestion"; else echo "FAIL  add a suggestion ($NEW)"; failed=1; fi
NEW_ID=$(echo "$NEW" | sed -n 's/.*"id":"\(s_[0-9a-f]*\)".*/\1/p')
check "refuse a duplicate"          409 -X POST "${JSON[@]}" -d "{\"category\":\"lab\",\"message\":\"$UNIQUE\"}" "$BASE/api/suggestions.php"
check "block abusive words"         422 -X POST "${JSON[@]}" -d '{"category":"lab","message":"This lab is sh1t and broken"}' "$BASE/api/suggestions.php"
check "catch the bot trap"          400 -X POST "${JSON[@]}" -d '{"category":"lab","message":"Buy cheap things now","website":"spam.example"}' "$BASE/api/suggestions.php"
check "block cross-site posts"      403 -X POST -H "Content-Type: application/json" -d '{"category":"lab","message":"No fetch header here"}' "$BASE/api/suggestions.php"
check "reject short message"        400 -X POST "${JSON[@]}" -d '{"category":"lab","message":"short"}' "$BASE/api/suggestions.php"
check "reject missing category"     400 -X POST "${JSON[@]}" -d '{"message":"No category given here"}' "$BASE/api/suggestions.php"
# Categories and topic tags
TAGGED="Tagged test suggestion $(date +%s)$RANDOM"
TAGGED_NEW=$(curl -s -X POST "${JSON[@]}" -d "{\"category\":\"general\",\"message\":\"$TAGGED\",\"tags\":[\"library\",\"wifi-it\"]}" "$BASE/api/suggestions.php")
if echo "$TAGGED_NEW" | grep -q '"tags":\["library","wifi-it"\]'; then echo "PASS  general suggestion with tags"; else echo "FAIL  general suggestion with tags ($TAGGED_NEW)"; failed=1; fi
TAGGED_ID=$(echo "$TAGGED_NEW" | sed -n 's/.*"id":"\(s_[0-9a-f]*\)".*/\1/p')
check "tags only for General"       400 -X POST "${JSON[@]}" -d '{"category":"lab","message":"Lab suggestion with a tag","tags":["library"]}' "$BASE/api/suggestions.php"
check "reject unknown tag"          400 -X POST "${JSON[@]}" -d '{"category":"general","message":"Suggestion with a made-up tag","tags":["nonsense"]}' "$BASE/api/suggestions.php"
check "reject more than 3 tags"     400 -X POST "${JSON[@]}" -d '{"category":"general","message":"Suggestion with four tags here","tags":["library","printing","events","travel"]}' "$BASE/api/suggestions.php"
check "filter by a new category"    200 "$BASE/api/suggestions.php?category=assessment"
check "reject bad module code"      400 -X POST "${JSON[@]}" -d '{"category":"lab","module_code":"wet101","message":"Bad module code test"}' "$BASE/api/suggestions.php"
BIG=$(head -c 20000 /dev/zero | tr '\0' 'a')
check "refuse a huge request (413)" 413 -X POST "${JSON[@]}" -d "{\"category\":\"lab\",\"message\":\"$BIG\"}" "$BASE/api/suggestions.php"
if curl -s -D - -o /dev/null "$BASE/api/suggestions.php" | grep -qi "content-security-policy"; then echo "PASS  API sends a security policy"; else echo "FAIL  API sends a security policy"; failed=1; fi
if curl -s "$BASE/" | grep -q 'http-equiv="Content-Security-Policy"'; then echo "PASS  pages carry a security policy"; else echo "FAIL  pages carry a security policy"; failed=1; fi
check "block spaced-out abusive word" 422 -X POST "${JSON[@]}" -d '{"category":"lab","message":"this lab is s h i t honestly"}' "$BASE/api/suggestions.php"
check "block look-alike letters"    422 -X POST "${JSON[@]}" -d '{"category":"lab","message":"this lab is \u0455h\u0456t honestly"}' "$BASE/api/suggestions.php"
SAFE_WORDS=$(curl -s -X POST "${JSON[@]}" -d "{\"category\":\"timetable\",\"message\":\"Scunthorpe campus bus test $(date +%s)$RANDOM\"}" "$BASE/api/suggestions.php")
if echo "$SAFE_WORDS" | grep -q '"ok":true'; then echo "PASS  no false alarm (Scunthorpe)"; else echo "FAIL  no false alarm (Scunthorpe) ($SAFE_WORDS)"; failed=1; fi
SAFE_ID=$(echo "$SAFE_WORDS" | sed -n 's/.*"id":"\(s_[0-9a-f]*\)".*/\1/p')
check "tags as an object refused"   400 -X POST "${JSON[@]}" -d '{"category":"general","message":"Tags sent as an object here","tags":{"a":"library"}}' "$BASE/api/suggestions.php"
check "array cookie doesn't crash"  401 -H "Cookie: fb_admin[]=x" "$BASE/api/admin.php?action=list"
check "reject invalid JSON"         400 -X POST "${JSON[@]}" -d '{oops' "$BASE/api/suggestions.php"

# POST: upvote
check "upvote a suggestion"         200 -X POST "${JSON[@]}" -d "{\"id\":\"$NEW_ID\"}" "$BASE/api/upvote.php"
check "upvote unknown id"           404 -X POST "${JSON[@]}" -d '{"id":"s_doesnotexist"}' "$BASE/api/upvote.php"
check "upvote missing id"           400 -X POST "${JSON[@]}" -d '{}' "$BASE/api/upvote.php"
check "wrong method is refused"     405 -X DELETE "$BASE/api/upvote.php"

# Staff-only actions are refused without logging in
check "status needs staff login"    401 -X POST "${JSON[@]}" -d "{\"id\":\"$NEW_ID\",\"status\":\"planned\"}" "$BASE/api/status.php"
check "dashboard needs login"       401 "$BASE/api/admin.php?action=list"
check "export needs login"          401 "$BASE/api/admin.php?action=export"
check "wrong password refused"      401 -X POST "${JSON[@]}" -d '{"password":"not-the-password"}' "$BASE/api/admin.php?action=login"

# The template's api.php passes requests to the same API
check "api.php lists suggestions"   200 "$BASE/api.php"
check "api.php validates input"     400 -X POST "${JSON[@]}" -d '{"name":"template example"}' "$BASE/api.php"

# Staff checks (only when the password is given)
if [ -n "$ADMIN_TEST_PASSWORD" ]; then
    check "staff login"             200 -X POST "${JSON[@]}" -d "{\"password\":\"$ADMIN_TEST_PASSWORD\"}" "$BASE/api/admin.php?action=login"
    check "dashboard: this month"   200 "$BASE/api/admin.php?action=list&from=$(date +%Y-%m-01)&to=$(date +%Y-%m-%d)"
    check "dashboard: bad dates"    400 "$BASE/api/admin.php?action=list&from=2026-12-31&to=2026-12-01"
    check "export CSV"              200 "$BASE/api/admin.php?action=export"
    check "set status to planned"   200 -X POST "${JSON[@]}" -d "{\"id\":\"$NEW_ID\",\"status\":\"planned\"}" "$BASE/api/status.php"
    check "reject unknown status"   400 -X POST "${JSON[@]}" -d "{\"id\":\"$NEW_ID\",\"status\":\"maybe\"}" "$BASE/api/status.php"
    check "hide a suggestion"       200 -X POST "${JSON[@]}" -d "{\"id\":\"$NEW_ID\",\"status\":\"hidden\"}" "$BASE/api/status.php"
    if curl -s "$BASE/api/suggestions.php" | grep -q "$UNIQUE"; then
        echo "FAIL  hidden suggestion is off the public list"; failed=1
    else
        echo "PASS  hidden suggestion is off the public list"
    fi
    check "dashboard: filter by tag"  200 "$BASE/api/admin.php?action=list&tag=library"
    check "dashboard: unknown tag"    400 "$BASE/api/admin.php?action=list&tag=nonsense"
    check "delete the test suggestion" 200 -X POST "${JSON[@]}" -d "{\"id\":\"$NEW_ID\"}" "$BASE/api/admin.php?action=delete"
    check "delete the Scunthorpe test" 200 -X POST "${JSON[@]}" -d "{\"id\":\"$SAFE_ID\"}" "$BASE/api/admin.php?action=delete"
    check "delete the tagged test"  200 -X POST "${JSON[@]}" -d "{\"id\":\"$TAGGED_ID\"}" "$BASE/api/admin.php?action=delete"
    check "staff logout"            200 -X POST "${JSON[@]}" "$BASE/api/admin.php?action=logout"
    check "cookie is dead after logout" 401 "$BASE/api/admin.php?action=list"
else
    echo "SKIP  staff checks (set ADMIN_TEST_PASSWORD to run them)"
fi

# A non-zero exit tells GitHub the tests failed, which stops the deployment.
exit $failed
