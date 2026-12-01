#!/usr/bin/env bash
# Runs on the CI runner after a release went live: checks the public addresses answer as they should.
#   bash scripts/deploy/cpanel/smoke.sh https://app.evenbooks.net https://api.evenbooks.net <sha>
set -euo pipefail
WEB="${1:?web url}"
API="${2:?api url}"
SHA="${3:-}"

wait_for() {   # url, expected status
  local code=000
  for _ in $(seq 1 30); do
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$1" || true)"
    [ "$code" = "$2" ] && return 0
    sleep 4
  done
  echo "FAIL $1 answered $code, expected $2"
  return 1
}

wait_for "$API/up" 200
echo "ok  API health"

# The code answering must be the release just switched to: PHP can go on running the previous one (release.sh).
if [ -n "$SHA" ]; then
  running=""
  for _ in $(seq 1 30); do
    running="$(curl -sI --max-time 20 "$API/up" | tr -d '\r' | sed -n 's/^[Xx]-[Rr]elease: *//p' || true)"
    [ "$running" = "$SHA" ] && break
    sleep 4
  done
  [ "$running" = "$SHA" ] || { echo "FAIL the API is still running release '${running:-unknown}', expected $SHA"; exit 1; }
  echo "ok  API runs $SHA"
fi

body="$(curl -s --max-time 20 "$API/api/v1/companies")"
[ "$body" = '{"message":"Unauthenticated."}' ] || { echo "FAIL API without a token answered: $body"; exit 1; }
echo "ok  API refuses an unauthenticated request with JSON 401"

headers="$(curl -sI --max-time 20 "$API/api/v1/companies")"
for h in x-content-type-options x-frame-options cache-control strict-transport-security; do
  grep -qi "^$h:" <<<"$headers" || { echo "FAIL API response lacks $h"; exit 1; }
done
echo "ok  API security headers (HSTS means the API sees the request as HTTPS)"

wait_for "$WEB/sign-in" 200   # the first request also starts the Node.js app
page="$(curl -s --max-time 20 "$WEB/sign-in")"
grep -q 'Sign in to Evenbooks' <<<"$page" || { echo "FAIL the sign-in page did not render"; exit 1; }
grep -q 'This page couldn' <<<"$page" && { echo "FAIL the sign-in page shows a server error"; exit 1; }
curl -sI --max-time 20 "$WEB/sign-in" | grep -qi '^x-frame-options: DENY' || { echo "FAIL web app lacks X-Frame-Options"; exit 1; }
echo "ok  sign-in page renders"

# Without a session every app page goes to sign-in. A 200 here means demo mode (LEDGERLY_API_URL missing
# from shared/web.env) or a guard that does not run.
got="$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 20 "$WEB/")"
[ "$got" = "307 $WEB/sign-in" ] || { echo "FAIL $WEB/ without a session answered '$got', expected '307 $WEB/sign-in'"; exit 1; }
echo "ok  web app sends visitors without a session to sign-in, at its public address"
