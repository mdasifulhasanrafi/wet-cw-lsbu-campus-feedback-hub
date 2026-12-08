#!/usr/bin/env bash
# Quick checks that the app works. Start the app first, then run:
#   bash test.sh http://localhost:8000
# The same script runs on GitHub before every deployment.
# It adds one test suggestion and one vote: discard the change to app/data/suggestions.json before you commit.

# Address to test: the first argument, or localhost if none is given.
BASE="${1:-http://localhost:8000}"
# Becomes 1 if any check fails.
failed=0

check() { # description, expected status, curl arguments...
    local name="$1" want="$2"; shift 2
    local got
    # Ask for the page and keep only the status code.
    got=$(curl -s -o /dev/null -w '%{http_code}' "$@")
    if [ "$got" = "$want" ]; then echo "PASS  $name"; else echo "FAIL  $name (got $got, wanted $want)"; failed=1; fi
}

JSON=(-H "Content-Type: application/json")

# Pages
check "wishlist page"               200 "$BASE/"
check "submit page"                 200 "$BASE/submit.html"
check "about page"                  200 "$BASE/about.html"

# GET: list, filter, sort
check "list suggestions"            200 "$BASE/api/suggestions.php"
check "filter and sort"             200 "$BASE/api/suggestions.php?category=lab&sort=top"
check "reject unknown category"     400 "$BASE/api/suggestions.php?category=nope"

# POST: add a suggestion (server-side validation)
check "add a suggestion"            201 -X POST "${JSON[@]}" -d '{"category":"lab","message":"Automated test suggestion"}' "$BASE/api/suggestions.php"
check "reject short message"        400 -X POST "${JSON[@]}" -d '{"category":"lab","message":"short"}' "$BASE/api/suggestions.php"
check "reject missing category"     400 -X POST "${JSON[@]}" -d '{"message":"No category given here"}' "$BASE/api/suggestions.php"
check "reject bad module code"      400 -X POST "${JSON[@]}" -d '{"category":"lab","module_code":"wet101","message":"Bad module code test"}' "$BASE/api/suggestions.php"
check "reject invalid JSON"         400 -X POST "${JSON[@]}" -d '{oops' "$BASE/api/suggestions.php"

# POST: upvote
check "upvote a suggestion"         200 -X POST "${JSON[@]}" -d '{"id":"s_6755a1c2e9f3b"}' "$BASE/api/upvote.php"
check "upvote unknown id"           404 -X POST "${JSON[@]}" -d '{"id":"s_doesnotexist"}' "$BASE/api/upvote.php"
check "upvote missing id"           400 -X POST "${JSON[@]}" -d '{}' "$BASE/api/upvote.php"
check "wrong method is refused"     405 -X DELETE "$BASE/api/upvote.php"

# POST: change status (Staff view)
check "set status to planned"       200 -X POST "${JSON[@]}" -d '{"id":"s_6755a1c2e9f3c","status":"planned"}' "$BASE/api/status.php"
check "reject unknown status"       400 -X POST "${JSON[@]}" -d '{"id":"s_6755a1c2e9f3c","status":"maybe"}' "$BASE/api/status.php"
check "status of unknown id"        404 -X POST "${JSON[@]}" -d '{"id":"s_doesnotexist","status":"done"}' "$BASE/api/status.php"
check "status needs POST"           405 "$BASE/api/status.php"

# The template's api.php passes requests to the same API
check "api.php lists suggestions"   200 "$BASE/api.php"
check "api.php validates input"     400 -X POST "${JSON[@]}" -d '{"name":"template example"}' "$BASE/api.php"
check "api.php status route"        200 -X POST "${JSON[@]}" -d '{"id":"s_6755a1c2e9f3c","status":"open"}' "$BASE/api.php?action=status"

# A non-zero exit tells GitHub the tests failed, which stops the deployment.
exit $failed
