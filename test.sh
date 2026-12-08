#!/usr/bin/env bash
# Quick checks that the app works. Start the app first, then run:
#   bash test.sh http://localhost:8000
# The same script runs on GitHub before every deployment. It changes no data.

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

# Add your own checks below.
check "items page"          200 "$BASE/"
check "add page"            200 "$BASE/add.html"
check "list items"          200 "$BASE/api.php"
check "reject empty name"   422 -X POST -d '{"name":""}' "$BASE/api.php"
# The data file must not be downloadable.
if curl -s "$BASE/data/data.json" | grep -q '"id"'; then
    echo "FAIL  data file is hidden"; failed=1
else
    echo "PASS  data file is hidden"
fi
# A non-zero exit tells GitHub the tests failed, which stops the deployment.
exit $failed
