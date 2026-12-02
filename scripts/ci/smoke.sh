#!/usr/bin/env bash
# After a deploy (.github/workflows/deploy.yml): the live site is running the build that was deployed,
# and answers. Fails if it is not so within two minutes (a deploy takes a moment to reach every
# location), and the workflow rolls back.
# Usage: scripts/ci/smoke.sh <hash the deploy shipped> [site]
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

expected=${1:?the hash the deploy shipped}
site=${2:-https://chordless.app}

for _ in $(seq 1 24); do
  live=$(scripts/ci/live-hash.sh "$site")
  [ "$live" = "$expected" ] && break
  sleep 5
done
if [ "$live" != "$expected" ]; then
  echo "The live site runs ${live:-an unknown build}, not ${expected:0:12}" >&2
  exit 1
fi

# The page, and the Worker (the API config is the Worker's own answer, not the static assets')
status=0
page=$(curl -fsS --max-time 20 "$site/") || status=1
grep -qi '<title>' <<<"$page" || { echo "$site/ is not the page" >&2; status=1; }
curl -fsS --max-time 20 "$site/api/config" | jq -e . >/dev/null || { echo "$site/api/config does not answer" >&2; status=1; }
# An unauthenticated request must reach each API, rather than being served the SPA fallback.
for path in /api/churches /api/churches/smoke/teams /api/church-invites/join /api/teams/smoke/data /api/teams/smoke/library/songs /api/account/drive/token; do
  response=$(curl -sS --max-time 20 -w $'\n%{http_code}' "$site$path") || { echo "$site$path did not answer" >&2; status=1; continue; }
  code=${response##*$'\n'}
  body=${response%$'\n'*}
  if [ "$code" != 401 ] || ! jq -e '.error | type == "string"' <<<"$body" >/dev/null; then
    echo "$site$path did not return the Worker's sign-in response (HTTP $code)" >&2
    status=1
  fi
done
# A malformed share ID must still reach the existing share handler.
share_status=$(curl -sS --max-time 20 -w $'\n%{http_code}' "$site/api/share/bad") || status=1
if [ "${share_status##*$'\n'}" != 404 ]; then
  echo "$site/api/share/bad did not reach the share handler" >&2
  status=1
fi
# The files of the app, as the page and the service worker name them. Each must be the file: the host answers a
# path it has not got with the app shell (200, HTML), and a page of HTML kept as the app's script blanked the
# app on 2026-12-01. The page and the API above answered, and the app was dead: so every script is fetched.
worker=$(curl -fsS --max-time 20 "$site/service-worker.js") || { echo "$site/service-worker.js does not answer" >&2; status=1; }
files=$(
  {
    grep -oE '(src|href)="/[^"]+\.(js|css)"' <<<"$page" | sed -E 's/^(src|href)="//; s/"$//'
    grep -oE "precache:[\`\"'][^\`\"']*" <<<"$worker" | sed -E 's/^precache://; s/^.//' | tr ',' '\n'
  } | grep '^/' | sort -u
)
count=$(grep -c . <<<"$files")
if [ "$count" -lt 50 ]; then
  echo "Could only find $count files the app is made of (the page's scripts and the worker's precache list): the check did not run" >&2
  status=1
else
  check_file() {
    local out code type
    out=$(curl -sS --max-time 30 -o /dev/null -w '%{http_code} %{content_type}' "$site$1") || { echo "$1: did not answer"; return; }
    code=${out%% *}
    type=${out#* }
    [ "$code" = 200 ] || { echo "$1: HTTP $code"; return; }
    case "$1" in
      *.html | /) ;;
      *) [[ $type == text/html* ]] && echo "$1: a page of HTML, not the file" ;;
    esac
  }
  export -f check_file
  export site
  problems=$(grep . <<<"$files" | xargs -P 8 -I{} bash -c 'check_file {}')
  if [ -n "$problems" ]; then
    echo "Files of the app that are not the file:" >&2
    echo "$problems" | head -20 >&2
    status=1
  else
    echo "All $count files of the app are the files."
  fi
fi
# A file that is not there is a 404 that is not kept. Not the app shell with a year of "immutable":
# a browser (and the edge) kept that under the script's name (docs/BUILD.md)
missing="/assets/smoke-missing-$RANDOM$RANDOM.js"
headers=$(curl -sS --max-time 20 -D - -o /dev/null -H 'Sec-Fetch-Mode: cors' -H 'Sec-Fetch-Dest: script' "$site$missing" | tr -d '\r')
if ! grep -qE '^HTTP/[0-9.]+ 404' <<<"$headers" || ! grep -qiE '^cache-control:.*no-store' <<<"$headers" || grep -qiE '^content-type:.*html' <<<"$headers"; then
  echo "$site$missing is not a 404 that is kept out of caches:" >&2
  head -8 <<<"$headers" >&2
  status=1
fi
[ $status = 0 ] && echo "The live site runs ${expected:0:12} and answers."
exit $status
