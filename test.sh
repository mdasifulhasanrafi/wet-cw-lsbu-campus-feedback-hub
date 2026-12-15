#!/usr/bin/env bash
# Quick checks that the app works. Start the app first, then run:
#   bash test.sh http://localhost:8000
# The same script runs on GitHub before every deployment.
#
# Most checks need the class code and the three demo accounts' passwords (they are in the team's report).
# The accounts' emails are in app/lib/users.php:
#   CLASS_TEST_CODE='…' ADMIN_TEST_PASSWORD='…' LECTURER_TEST_PASSWORD='…' REP_TEST_PASSWORD='…' \
#     bash test.sh http://localhost:8000
# Without them, only the public checks run. Test posts are deleted again at the end.

# Address to test: the first argument, or localhost if none is given.
BASE="${1:-http://localhost:8000}"
CLASS_CODE="$CLASS_TEST_CODE"
STAFF_PW="$ADMIN_TEST_PASSWORD"
LECTURER_PW="$LECTURER_TEST_PASSWORD"
REP_PW="$REP_TEST_PASSWORD"
STAFF_EMAIL="staff@demo.lsbu.ac.uk"
LECTURER_EMAIL="lecturer@demo.lsbu.ac.uk"
REP_EMAIL="rep@demo.lsbu.ac.uk"

# Becomes 1 if any check fails.
failed=0
OUTSIDER=$(mktemp)   # a visitor with no class code
STUDENT=$(mktemp)    # a student who entered the class code
STUDENT2=$(mktemp)   # a second student
REP=$(mktemp)
LECTURER=$(mktemp)
STAFF=$(mktemp)
trap 'rm -f "$OUTSIDER" "$STUDENT" "$STUDENT2" "$REP" "$LECTURER" "$STAFF"' EXIT

pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; failed=1; }

check() { # description, expected status, cookie jar, curl arguments...
    local name="$1" want="$2" jar="$3"; shift 3
    local got
    # Ask for the page and keep only the status code.
    got=$(curl -s -o /dev/null -w '%{http_code}' -b "$jar" -c "$jar" "$@")
    if [ "$got" = "$want" ]; then pass "$name"; else fail "$name (got $got, wanted $want)"; fi
}

call() { # cookie jar, curl arguments... → prints the reply body
    local jar="$1"; shift
    curl -s -b "$jar" -c "$jar" "$@"
}

id_of() { sed -n 's/.*"id":"\(s_[0-9a-f]*\)".*/\1/p' | head -n 1; }

# Our JavaScript sends X-Requested-With: fetch with every change. The API refuses changes without it.
JSON=(-H "Content-Type: application/json" -H "X-Requested-With: fetch")
STAMP="$(date +%s)$RANDOM"

# ----- Pages -----
check "wishlist page"               200 "$OUTSIDER" "$BASE/"
check "submit page"                 200 "$OUTSIDER" "$BASE/submit.html"
check "about page"                  200 "$OUTSIDER" "$BASE/about.html"
check "sign-in page"                200 "$OUTSIDER" "$BASE/admin.html"

# ----- Reading is open to everyone -----
check "list suggestions"            200 "$OUTSIDER" "$BASE/api/suggestions.php"
check "filter and sort"             200 "$OUTSIDER" "$BASE/api/suggestions.php?category=lab&sort=top"
check "filter by who it is for"     200 "$OUTSIDER" "$BASE/api/suggestions.php?audience=library&sort=discussed"
check "reject unknown category"     400 "$OUTSIDER" "$BASE/api/suggestions.php?category=nope"
check "reject unknown audience"     400 "$OUTSIDER" "$BASE/api/suggestions.php?audience=nope"
if call "$OUTSIDER" "$BASE/api/suggestions.php" | grep -q '"voters"\|"reports"\|"reporters"'; then
    fail "public list hides voters and reports"
else
    pass "public list hides voters and reports"
fi
PUBLIC_ID=$(call "$OUTSIDER" "$BASE/api/suggestions.php?sort=new" | id_of)
check "read comments"               200 "$OUTSIDER" "$BASE/api/comments.php?id=$PUBLIC_ID"

# ----- Outsiders (no class code) can't take part -----
check "outsider can't post"         401 "$OUTSIDER" -X POST "${JSON[@]}" -d '{"category":"lab","audience":"it","message":"Outsider trying to post here"}' "$BASE/api/suggestions.php"
check "outsider can't vote"         401 "$OUTSIDER" -X POST "${JSON[@]}" -d "{\"id\":\"$PUBLIC_ID\"}" "$BASE/api/upvote.php"
check "outsider can't comment"      401 "$OUTSIDER" -X POST "${JSON[@]}" -d "{\"id\":\"$PUBLIC_ID\",\"message\":\"Outsider comment\"}" "$BASE/api/comments.php"
check "outsider can't report"       401 "$OUTSIDER" -X POST "${JSON[@]}" -d "{\"id\":\"$PUBLIC_ID\",\"reason\":\"spam\"}" "$BASE/api/report.php"
check "wrong class code refused"    401 "$OUTSIDER" -X POST "${JSON[@]}" -d '{"code":"not-the-code"}' "$BASE/api/admin.php?action=join"
check "forged class cookie refused" 401 "$OUTSIDER" -H "Cookie: fb_class=aaaaaaaaaaaaaaaaaaaaaaaa.9999999999.forged" -X POST "${JSON[@]}" -d "{\"id\":\"$PUBLIC_ID\"}" "$BASE/api/upvote.php"

check "array cookie doesn't crash"  401 "$OUTSIDER" -H "Cookie: fb_admin[]=x" "$BASE/api/admin.php?action=list"
check "dashboard needs login"       401 "$OUTSIDER" "$BASE/api/admin.php?action=list"
check "api.php lists suggestions"   200 "$OUTSIDER" "$BASE/api.php"
if curl -s -D - -o /dev/null "$BASE/api/suggestions.php" | grep -qi "content-security-policy"; then pass "API sends a security policy"; else fail "API sends a security policy"; fi
if curl -s "$BASE/" | grep -q 'http-equiv="Content-Security-Policy"'; then pass "pages carry a security policy"; else fail "pages carry a security policy"; fi

if [ -z "$CLASS_CODE" ] || [ -z "$STAFF_PW" ] || [ -z "$LECTURER_PW" ] || [ -z "$REP_PW" ]; then
    echo "SKIP  student, rep, lecturer and staff checks (set CLASS_TEST_CODE and the three *_TEST_PASSWORD variables)"
    exit $failed
fi

# ----- Students: class code, then anonymous posts wait for a moderator -----
check "student enters class code"   200 "$STUDENT" -X POST "${JSON[@]}" -d "{\"code\":\"$CLASS_CODE\"}" "$BASE/api/admin.php?action=join"
check "second student joins"        200 "$STUDENT2" -X POST "${JSON[@]}" -d "{\"code\":\"$CLASS_CODE\"}" "$BASE/api/admin.php?action=join"
UNIQUE="Automated test suggestion $STAMP"
NEW=$(call "$STUDENT" -X POST "${JSON[@]}" -d "{\"category\":\"lab\",\"audience\":\"it\",\"message\":\"$UNIQUE\"}" "$BASE/api/suggestions.php")
if echo "$NEW" | grep -q '"status":"pending"'; then pass "student post waits for review"; else fail "student post waits for review ($NEW)"; fi
if echo "$NEW" | grep -q '"author":"student"'; then pass "student post is anonymous"; else fail "student post is anonymous ($NEW)"; fi
NEW_ID=$(echo "$NEW" | id_of)
if call "$OUTSIDER" "$BASE/api/suggestions.php" | grep -q "$UNIQUE"; then fail "pending post is not public"; else pass "pending post is not public"; fi
MINE=$(call "$OUTSIDER" "$BASE/api/suggestions.php?mine=$NEW_ID")
if echo "$MINE" | grep -q '"status":"pending"' && ! echo "$MINE" | grep -q "$UNIQUE"; then pass "my suggestions: status shown, text not sent"; else fail "my suggestions: status shown, text not sent ($MINE)"; fi
check "my suggestions: bad id refused"   400 "$OUTSIDER" "$BASE/api/suggestions.php?mine=../data"
check "my suggestions: too many ids"     400 "$OUTSIDER" "$BASE/api/suggestions.php?mine=$(seq -f 's_aaaaaaaaa%02g' -s, 1 21)"
check "my suggestions: array refused"    400 "$OUTSIDER" "$BASE/api/suggestions.php?mine[]=x"
check "can't vote on a pending post" 404 "$STUDENT" -X POST "${JSON[@]}" -d "{\"id\":\"$NEW_ID\"}" "$BASE/api/upvote.php"
check "refuse a duplicate"          409 "$STUDENT" -X POST "${JSON[@]}" -d "{\"category\":\"lab\",\"audience\":\"it\",\"message\":\"$UNIQUE\"}" "$BASE/api/suggestions.php"
check "audience is required"        400 "$STUDENT" -X POST "${JSON[@]}" -d '{"category":"lab","message":"No audience given in this one"}' "$BASE/api/suggestions.php"
check "reject unknown audience"     400 "$STUDENT" -X POST "${JSON[@]}" -d '{"category":"lab","audience":"aliens","message":"Unknown audience test here"}' "$BASE/api/suggestions.php"
check "block abusive words"         422 "$STUDENT" -X POST "${JSON[@]}" -d '{"category":"lab","audience":"it","message":"This lab is sh1t and broken"}' "$BASE/api/suggestions.php"
check "catch the bot trap"          400 "$STUDENT" -X POST "${JSON[@]}" -d '{"category":"lab","audience":"it","message":"Buy cheap things now","website":"spam.example"}' "$BASE/api/suggestions.php"
check "block cross-site posts"      403 "$STUDENT" -X POST -H "Content-Type: application/json" -d '{"category":"lab","audience":"it","message":"No fetch header here"}' "$BASE/api/suggestions.php"
check "reject short message"        400 "$STUDENT" -X POST "${JSON[@]}" -d '{"category":"lab","audience":"it","message":"short"}' "$BASE/api/suggestions.php"
check "reject missing category"     400 "$STUDENT" -X POST "${JSON[@]}" -d '{"audience":"it","message":"No category given here"}' "$BASE/api/suggestions.php"
TAGGED="Tagged test suggestion $STAMP"
TAGGED_NEW=$(call "$STUDENT" -X POST "${JSON[@]}" -d "{\"category\":\"general\",\"audience\":\"library\",\"message\":\"$TAGGED\",\"tags\":[\"library\",\"wifi-it\"]}" "$BASE/api/suggestions.php")
if echo "$TAGGED_NEW" | grep -q '"tags":\["library","wifi-it"\]'; then pass "general suggestion with tags"; else fail "general suggestion with tags ($TAGGED_NEW)"; fi
TAGGED_ID=$(echo "$TAGGED_NEW" | id_of)
check "tags only for General"       400 "$STUDENT" -X POST "${JSON[@]}" -d '{"category":"lab","audience":"it","message":"Lab suggestion with a tag","tags":["library"]}' "$BASE/api/suggestions.php"
check "reject unknown tag"          400 "$STUDENT" -X POST "${JSON[@]}" -d '{"category":"general","audience":"it","message":"Suggestion with a made-up tag","tags":["nonsense"]}' "$BASE/api/suggestions.php"
check "reject more than 3 tags"     400 "$STUDENT" -X POST "${JSON[@]}" -d '{"category":"general","audience":"it","message":"Suggestion with four tags here","tags":["library","printing","events","travel"]}' "$BASE/api/suggestions.php"
check "reject bad module code"      400 "$STUDENT" -X POST "${JSON[@]}" -d '{"category":"lab","audience":"it","module_code":"wet101","message":"Bad module code test"}' "$BASE/api/suggestions.php"
BIG=$(head -c 20000 /dev/zero | tr '\0' 'a')
check "refuse a huge request (413)" 413 "$STUDENT" -X POST "${JSON[@]}" -d "{\"category\":\"lab\",\"audience\":\"it\",\"message\":\"$BIG\"}" "$BASE/api/suggestions.php"
check "block spaced-out abusive word" 422 "$STUDENT" -X POST "${JSON[@]}" -d '{"category":"lab","audience":"it","message":"this lab is s h i t honestly"}' "$BASE/api/suggestions.php"
check "block look-alike letters"    422 "$STUDENT" -X POST "${JSON[@]}" -d '{"category":"lab","audience":"it","message":"this lab is ѕhіt honestly"}' "$BASE/api/suggestions.php"
SAFE_WORDS=$(call "$STUDENT" -X POST "${JSON[@]}" -d "{\"category\":\"timetable\",\"audience\":\"estates\",\"message\":\"Scunthorpe campus bus test $STAMP\"}" "$BASE/api/suggestions.php")
if echo "$SAFE_WORDS" | grep -q '"ok":true'; then pass "no false alarm (Scunthorpe)"; else fail "no false alarm (Scunthorpe) ($SAFE_WORDS)"; fi
SAFE_ID=$(echo "$SAFE_WORDS" | id_of)
check "tags as an object refused"   400 "$STUDENT" -X POST "${JSON[@]}" -d '{"category":"general","audience":"it","message":"Tags sent as an object here","tags":{"a":"library"}}' "$BASE/api/suggestions.php"
check "reject invalid JSON"         400 "$STUDENT" -X POST "${JSON[@]}" -d '{oops' "$BASE/api/suggestions.php"

# ----- Course rep: verified post, live at once -----
check "wrong rep password refused"  401 "$REP" -X POST "${JSON[@]}" -d "{\"email\":\"$REP_EMAIL\",\"password\":\"not-the-password\"}" "$BASE/api/admin.php?action=login"
check "course rep signs in"         200 "$REP" -X POST "${JSON[@]}" -d "{\"email\":\"$REP_EMAIL\",\"password\":\"$REP_PW\"}" "$BASE/api/admin.php?action=login"
if call "$REP" "$BASE/api/admin.php?action=session" | grep -q '"name":"BSc IT Course Rep"'; then pass "session shows the rep's name"; else fail "session shows the rep's name"; fi
REP_MSG="Rep test suggestion $STAMP"
REP_NEW=$(call "$REP" -X POST "${JSON[@]}" -d "{\"category\":\"lecture\",\"audience\":\"module\",\"message\":\"$REP_MSG\"}" "$BASE/api/suggestions.php")
if echo "$REP_NEW" | grep -q '"author":"rep"' && echo "$REP_NEW" | grep -q '"status":"open"'; then pass "rep post is verified and live"; else fail "rep post is verified and live ($REP_NEW)"; fi
if echo "$REP_NEW" | grep -q '"author_name":"BSc IT Course Rep"'; then pass "rep post shows their name"; else fail "rep post shows their name ($REP_NEW)"; fi
REP_ID=$(echo "$REP_NEW" | id_of)
check "rep can't moderate"          401 "$REP" "$BASE/api/admin.php?action=list"
check "rep can't write official reply" 401 "$REP" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"text\":\"Not allowed\"}" "$BASE/api/reply.php"
ANON=$(call "$REP" -X POST "${JSON[@]}" -d "{\"category\":\"lecture\",\"audience\":\"module\",\"message\":\"Rep posting anonymously $STAMP\",\"anonymous\":true}" "$BASE/api/suggestions.php")
if echo "$ANON" | grep -q '"author":"student"' && echo "$ANON" | grep -q '"author_name":null'; then pass "rep can post anonymously (no name)"; else fail "rep can post anonymously (no name) ($ANON)"; fi
ANON_ID=$(echo "$ANON" | id_of)
REP_COMMENT=$(call "$REP" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"message\":\"Rep comment $STAMP\"}" "$BASE/api/comments.php")
if echo "$REP_COMMENT" | grep -q '"pending":false'; then pass "rep comment appears at once"; else fail "rep comment appears at once ($REP_COMMENT)"; fi

# ----- Votes: one per person, checked on the server -----
check "upvote a suggestion"         200 "$STUDENT" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\"}" "$BASE/api/upvote.php"
check "second vote refused (409)"   409 "$STUDENT" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"direction\":\"down\"}" "$BASE/api/upvote.php"
check "another student downvotes"   200 "$STUDENT2" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"direction\":\"down\"}" "$BASE/api/upvote.php"
if call "$STUDENT" "$BASE/api/suggestions.php" | tr '}' '\n' | grep "$REP_ID" | grep -q '"my_vote":"up"'; then pass "server remembers my vote"; else fail "server remembers my vote"; fi
check "reject bad vote direction"   400 "$STUDENT" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"direction\":\"sideways\"}" "$BASE/api/upvote.php"
check "upvote unknown id"           404 "$STUDENT" -X POST "${JSON[@]}" -d '{"id":"s_doesnotexist"}' "$BASE/api/upvote.php"
check "upvote missing id"           400 "$STUDENT" -X POST "${JSON[@]}" -d '{}' "$BASE/api/upvote.php"
check "wrong method is refused"     405 "$STUDENT" -X DELETE "$BASE/api/upvote.php"

# ----- Comments and reports -----
STUDENT_COMMENT=$(call "$STUDENT" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"message\":\"Student comment $STAMP\"}" "$BASE/api/comments.php")
if echo "$STUDENT_COMMENT" | grep -q '"pending":true'; then pass "student comment waits for review"; else fail "student comment waits for review ($STUDENT_COMMENT)"; fi
COMMENT_ID=$(echo "$STUDENT_COMMENT" | sed -n 's/.*"id":"\(c_[0-9a-f]*\)".*/\1/p')
if call "$OUTSIDER" "$BASE/api/comments.php?id=$REP_ID" | grep -q "Student comment $STAMP"; then fail "pending comment is not public"; else pass "pending comment is not public"; fi
check "comment on unknown post"     404 "$STUDENT" -X POST "${JSON[@]}" -d '{"id":"s_doesnotexist","message":"Hello there"}' "$BASE/api/comments.php"
check "block abusive comment"       422 "$STUDENT" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"message\":\"what a load of crap\"}" "$BASE/api/comments.php"
check "report needs a reason"       400 "$STUDENT" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\"}" "$BASE/api/report.php"
check "report a suggestion"         200 "$STUDENT" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"reason\":\"wrong-place\"}" "$BASE/api/report.php"
check "second report refused (409)" 409 "$STUDENT" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"reason\":\"spam\"}" "$BASE/api/report.php"

# ----- Lecturer: official reply -----
check "lecturer signs in"           200 "$LECTURER" -X POST "${JSON[@]}" -d "{\"email\":\"$LECTURER_EMAIL\",\"password\":\"$LECTURER_PW\"}" "$BASE/api/admin.php?action=login"
check "lecturer writes official reply" 200 "$LECTURER" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"text\":\"Thanks, we will do this from next week.\"}" "$BASE/api/reply.php"
if call "$OUTSIDER" "$BASE/api/suggestions.php" | grep -q 'we will do this from next week'; then pass "official reply is public"; else fail "official reply is public"; fi
check "block abusive reply"         422 "$LECTURER" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"text\":\"this is bullshit\"}" "$BASE/api/reply.php"
check "lecturer can't moderate"     401 "$LECTURER" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"status\":\"hidden\"}" "$BASE/api/status.php"
check "lecturer signs out"          200 "$LECTURER" -X POST "${JSON[@]}" "$BASE/api/admin.php?action=logout"
check "lecturer cookie dead after sign-out" 401 "$LECTURER" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"text\":\"Should fail now\"}" "$BASE/api/reply.php"

# ----- Staff-only actions are refused without signing in -----
check "status needs staff login"    401 "$OUTSIDER" -X POST "${JSON[@]}" -d "{\"id\":\"$NEW_ID\",\"status\":\"planned\"}" "$BASE/api/status.php"
check "queue needs login"           401 "$OUTSIDER" "$BASE/api/admin.php?action=queue"
check "export needs login"          401 "$OUTSIDER" "$BASE/api/admin.php?action=export"
check "wrong password refused"      401 "$OUTSIDER" -X POST "${JSON[@]}" -d "{\"email\":\"$STAFF_EMAIL\",\"password\":\"not-the-password\"}" "$BASE/api/admin.php?action=login"
check "unknown email refused"       401 "$OUTSIDER" -X POST "${JSON[@]}" -d '{"email":"dean@demo.lsbu.ac.uk","password":"x"}' "$BASE/api/admin.php?action=login"
check "not an email refused"        400 "$OUTSIDER" -X POST "${JSON[@]}" -d '{"email":"staff","password":"x"}' "$BASE/api/admin.php?action=login"
check "email as array refused"      400 "$OUTSIDER" -X POST "${JSON[@]}" -d '{"email":["a@b.co"],"password":"x"}' "$BASE/api/admin.php?action=login"
check "reply needs a sign-in"       401 "$OUTSIDER" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"text\":\"Hello\"}" "$BASE/api/reply.php"

# ----- The template's api.php passes requests to the same API -----
check "api.php needs the class code" 401 "$OUTSIDER" -X POST "${JSON[@]}" -d '{"name":"template example"}' "$BASE/api.php"
check "api.php validates input"     400 "$STUDENT" -X POST "${JSON[@]}" -d '{"name":"template example"}' "$BASE/api.php"
check "api.php reads comments"      200 "$OUTSIDER" "$BASE/api.php?action=comments&id=$REP_ID"

# ----- Staff: moderation -----
check "staff login (email any case)" 200 "$STAFF" -X POST "${JSON[@]}" -d "{\"email\":\"Staff@Demo.LSBU.ac.uk\",\"password\":\"$STAFF_PW\"}" "$BASE/api/admin.php?action=login"
QUEUE=$(call "$STAFF" "$BASE/api/admin.php?action=queue")
if echo "$QUEUE" | grep -q "$UNIQUE" && echo "$QUEUE" | grep -q "Student comment $STAMP"; then pass "review queue lists new posts and comments"; else fail "review queue lists new posts and comments"; fi
check "approve the student post"    200 "$STAFF" -X POST "${JSON[@]}" -d "{\"id\":\"$NEW_ID\",\"status\":\"open\"}" "$BASE/api/status.php"
if call "$OUTSIDER" "$BASE/api/suggestions.php" | grep -q "$UNIQUE"; then pass "approved post is public"; else fail "approved post is public"; fi
check "approve the student comment" 200 "$STAFF" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"comment_id\":\"$COMMENT_ID\",\"status\":\"visible\"}" "$BASE/api/admin.php?action=comment_status"
if call "$OUTSIDER" "$BASE/api/comments.php?id=$REP_ID" | grep -q "Student comment $STAMP"; then pass "approved comment is public"; else fail "approved comment is public"; fi
check "reject bad comment status"   400 "$STAFF" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"comment_id\":\"$COMMENT_ID\",\"status\":\"maybe\"}" "$BASE/api/admin.php?action=comment_status"
check "delete the comment"          200 "$STAFF" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"comment_id\":\"$COMMENT_ID\"}" "$BASE/api/admin.php?action=comment_delete"
check "clear the reports"           200 "$STAFF" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\"}" "$BASE/api/admin.php?action=clear_reports"
check "reset the votes"             200 "$STAFF" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\"}" "$BASE/api/admin.php?action=reset_votes"
check "can vote again after reset"  200 "$STUDENT" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\"}" "$BASE/api/upvote.php"
check "staff removes the reply"     200 "$STAFF" -X POST "${JSON[@]}" -d "{\"id\":\"$REP_ID\",\"remove\":true}" "$BASE/api/reply.php"
check "dashboard: this month"       200 "$STAFF" "$BASE/api/admin.php?action=list&from=$(date +%Y-%m-01)&to=$(date +%Y-%m-%d)"
check "dashboard: bad dates"        400 "$STAFF" "$BASE/api/admin.php?action=list&from=2026-12-31&to=2026-12-01"
check "dashboard: waiting for review" 200 "$STAFF" "$BASE/api/admin.php?action=list&status=pending"
check "dashboard: reported only"    200 "$STAFF" "$BASE/api/admin.php?action=list&status=reported"
check "dashboard: for and from"     200 "$STAFF" "$BASE/api/admin.php?action=list&audience=it&author=rep"
check "dashboard: unknown audience" 400 "$STAFF" "$BASE/api/admin.php?action=list&audience=nope"
check "dashboard: filter by tag"    200 "$STAFF" "$BASE/api/admin.php?action=list&tag=library"
check "dashboard: unknown tag"      400 "$STAFF" "$BASE/api/admin.php?action=list&tag=nonsense"
if call "$STAFF" "$BASE/api/admin.php?action=export" | head -n 1 | grep -q "Official reply"; then pass "export CSV"; else fail "export CSV"; fi
check "set status to planned"       200 "$STAFF" -X POST "${JSON[@]}" -d "{\"id\":\"$NEW_ID\",\"status\":\"planned\"}" "$BASE/api/status.php"
check "reject unknown status"       400 "$STAFF" -X POST "${JSON[@]}" -d "{\"id\":\"$NEW_ID\",\"status\":\"maybe\"}" "$BASE/api/status.php"
check "hide a suggestion"           200 "$STAFF" -X POST "${JSON[@]}" -d "{\"id\":\"$NEW_ID\",\"status\":\"hidden\"}" "$BASE/api/status.php"
if call "$OUTSIDER" "$BASE/api/suggestions.php" | grep -q "$UNIQUE"; then fail "hidden suggestion is off the public list"; else pass "hidden suggestion is off the public list"; fi

# ----- Tidy up: delete every test post -----
for id in "$NEW_ID" "$TAGGED_ID" "$SAFE_ID" "$REP_ID" "$ANON_ID"; do
    check "delete test post $id"    200 "$STAFF" -X POST "${JSON[@]}" -d "{\"id\":\"$id\"}" "$BASE/api/admin.php?action=delete"
done
check "staff logout"                200 "$STAFF" -X POST "${JSON[@]}" "$BASE/api/admin.php?action=logout"
check "cookie is dead after logout" 401 "$STAFF" "$BASE/api/admin.php?action=list"
check "rep still signed in (own role)" 200 "$REP" "$BASE/api/admin.php?action=session"

# A non-zero exit tells GitHub the tests failed, which stops the deployment.
exit $failed
