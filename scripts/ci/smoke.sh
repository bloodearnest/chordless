#!/usr/bin/env bash
# After a deploy (.github/workflows/deploy.yml): the live site is running the build that was deployed,
# and answers. Fails if it is not so within two minutes (a deploy takes a moment to reach every
# location), and the workflow rolls back.
# Usage: scripts/ci/smoke.sh <hash the deploy shipped> [site]
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

expected=${1:?the hash the deploy shipped}
site=${2:-https://chordless.app}
# Tests supply a simulated multi-version rollout. A deploy and local preview use the same Worker policy.
expected_policy=${SMOKE_EXPECTED_POLICY:-}
if [ -z "$expected_policy" ]; then
  expected_policy=$(node scripts/expected-api.ts) || exit 1
fi
# How long the files of the app may take to be served everywhere after a deploy (SMOKE_FILES_WAIT, seconds)
FILES_WAIT=${SMOKE_FILES_WAIT:-120}
# How long between asking again (SMOKE_RETRY_SECONDS: a test shortens it)
RETRY=${SMOKE_RETRY_SECONDS:-10}

for _ in $(seq 1 24); do
  live=$(scripts/ci/live-hash.sh "$site")
  [ "$live" = "$expected" ] && break
  sleep 5
done
if [ "$live" != "$expected" ]; then
  echo "The live site runs ${live:-an unknown build}, not ${expected:0:12}" >&2
  exit 1
fi

# The page, and the Worker (the API's sign-in answers are the Worker's own, not the static assets'). The same wait as the
# files below: a location that serves the new assets can still run the old Worker for a moment, and on 2026-12-05 seven
# deploys of a run of twenty-five were rolled back for /api answering with the app shell. Prints a line for each problem.
api_problems() {
  local page response code body path share manifest major policy
  # A new client can arrive at an edge before the Worker it needs. Check both
  # on every retry, using the manifest for the exact deployment under test.
  manifest=$(curl -fsS --max-time 20 -H 'Cache-Control: no-cache' "$site/version.json?$(date +%s)$RANDOM")
  major=$(jq -er --arg hash "$expected" '
    def positive: type == "number" and . > 0 and . == floor;
    select(.hash == $hash) | .client |
    select(.buildId | test("^[0-9a-f]{64}$")) |
    select(.indexedDB.version | positive) |
    select(.indexedDB.oldestUpgradable | positive) |
    select(.indexedDB.oldestUpgradable <= .indexedDB.version) |
    .apiMajor | select(positive)' <<<"$manifest")
  if [ -z "$major" ]; then
    echo "$site/version.json has no valid client release for the expected build"
  else
    if ! policy=$(curl -fsS --max-time 20 "$site/api/compatibility") ||
      ! jq -es --argjson major "$major" '
        def versions: type == "array" and all(.[]; type == "number" and . > 0 and . == floor);
        length == 1 and (.[0] |
          (.supported | versions and index($major) != null) and
          (.retired | versions) and
          (.supported - .retired == .supported))' <<<"$policy" >/dev/null; then
      echo "$site/api/compatibility does not confirm support for client API v$major"
    elif ! jq -e --argjson expected "$expected_policy" '
      (.supported | sort) == ($expected.supported | sort) and
      (.retired | sort) == ($expected.retired | sort)' <<<"$policy" >/dev/null; then
      echo "$site/api/compatibility does not match expected API policy $expected_policy"
    fi
  fi
  page=$(curl -fsS --max-time 20 "$site/") || echo "$site/ does not answer"
  grep -qi '<title>' <<<"$page" || echo "$site/ is not the page"
  if [ -n "${CLIENT_VERSION:-}" ]; then
    local label
    label=$(jq -er --arg version "$CLIENT_VERSION" '.client | select(.version == $version) | .version + " " + .buildId' <<<"$manifest")
    if [ -z "$label" ] || ! grep -Fq "name=\"chordless-release\" content=\"$label\"" <<<"$page"; then
      echo "The page and manifest do not both identify client $CLIENT_VERSION"
    fi
  fi
  # An unauthenticated request must reach each API, rather than being served the SPA fallback.
  for path in /api/v2/churches /api/v2/churches/smoke/teams /api/v2/church-invites/join /api/v2/teams/smoke/data /api/v2/teams/smoke/library/songs /api/v2/account /api/v2/account/library /api/v2/account/overlays; do
    response=$(curl -sS --max-time 20 -w $'\n%{http_code}' "$site$path") || { echo "$site$path did not answer"; continue; }
    code=${response##*$'\n'}
    body=${response%$'\n'*}
    if [ "$code" != 401 ] || ! jq -e '.error | type == "string"' <<<"$body" >/dev/null 2>&1; then
      echo "$site$path did not return the Worker's sign-in response (HTTP $code)"
    fi
  done
  # A share link nobody made must reach the share handler, which looks it up in the Cloudflare D1 database: its own 404
  # (the app shell would be a 200, and a Worker with no D1 tables a 500)
  share=$(curl -sS --max-time 20 -w $'\n%{http_code}' "$site/api/v2/shares/sh_smokeSmokeSmokeSmokeSm") || share=
  [ "${share##*$'\n'}" = 404 ] || echo "$site/api/v2/shares/<an id nobody made> did not reach the share handler (HTTP ${share##*$'\n'}: ${share%$'\n'*})"
}
status=0
waited=0
problems=$(api_problems)
while [ -n "$problems" ] && [ "$waited" -lt "$FILES_WAIT" ]; do
  sleep 10
  waited=$((waited + 10))
  problems=$(api_problems)
done
if [ -n "$problems" ]; then
  echo "The page or the Worker did not answer as it should, after ${waited}s:" >&2
  echo "$problems" >&2
  status=1
elif [ "$waited" -gt 0 ]; then
  echo "::warning::The Worker did not answer as the new build for the first ${waited}s after the deploy (a deploy reaching every location)"
fi
# The files of the app, as the page and the service worker name them. Each must be the file: the host answers a
# path it has not got with the app shell (200, HTML), and a page of HTML kept as the app's script blanked the
# app on 2026-12-01. The page and the API above answered, and the app was dead: so every script is fetched.
#
# The page and the service worker are fetched again each time, and past any cache (as the hash above is): a copy of them
# from the build before, which a location kept for a moment after the deploy, names the files of that build, which the new
# version does not have, so every one is a 404 for as long as it is asked for. On 2026-12-17 two deploys of three were
# rolled back for that, with the build good: the list of files was made once, from the old copy, and asked for for two minutes.
files=
count=0
fetch_problem=
list_files() {
  local page worker stamp
  stamp=$(date +%s)$RANDOM
  fetch_problem=
  page=$(curl -fsS --max-time 20 -H 'Cache-Control: no-cache' "$site/?$stamp") || fetch_problem="$site/ does not answer"
  worker=$(curl -fsS --max-time 20 -H 'Cache-Control: no-cache' "$site/service-worker.js?$stamp") || fetch_problem="$site/service-worker.js does not answer"
  files=$(
    {
      grep -oE '(src|href)="/[^"]+\.(js|css)"' <<<"$page" | sed -E 's/^(src|href)="//; s/"$//'
      grep -oE "precache:[\`\"'][^\`\"']*" <<<"$worker" | sed -E 's/^precache://; s/^.//' | tr ',' '\n'
    } | grep '^/' | sort -u
  )
  count=$(grep -c . <<<"$files")
  if [ -z "$fetch_problem" ] && [ "$count" -lt 50 ]; then
    fetch_problem="Could only find $count files the app is made of (the page's scripts and the worker's precache list): the check did not run"
  fi
}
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
# A deploy takes a moment to reach every location (as the hash above waits for): on 2026-12-02 two files of 238 were
# 404 for the runner for the first seconds after a deploy, and a good build was rolled back. So it is asked again, for up
# to two minutes, and only a file that never comes fails. (The service worker and the Worker now keep such a moment from
# doing harm, docs/BUILD.md: a failed install is tried again.)
waited=0
while :; do
  list_files
  if [ -n "$fetch_problem" ]; then
    problems=$fetch_problem
  else
    problems=$(grep . <<<"$files" | xargs -P 8 -I{} bash -c 'check_file {}')
  fi
  { [ -z "$problems" ] || [ "$waited" -ge "$FILES_WAIT" ]; } && break
  sleep "$RETRY"
  waited=$((waited + RETRY))
done
if [ -n "$problems" ]; then
  echo "Files of the app that are not the file, after ${waited}s:" >&2
  echo "$problems" | head -20 >&2
  status=1
else
  echo "All $count files of the app are the files."
  [ "$waited" -gt 0 ] && echo "::warning::Some files of the app were not served for the first ${waited}s after the deploy (a deploy reaching every location): a person who opened the app then had a broken page for that long"
fi
# A file that is not there is a 404 that is not kept. Not the app shell with a year of "immutable":
# a browser (and the edge) kept that under the script's name (docs/BUILD.md)
missing="/assets/smoke-missing-$RANDOM$RANDOM.js"
missing_ok() {
  headers=$(curl -sS --max-time 20 -D - -o /dev/null -H 'Sec-Fetch-Mode: cors' -H 'Sec-Fetch-Dest: script' "$site$missing" | tr -d '\r')
  grep -qE '^HTTP/[0-9.]+ 404' <<<"$headers" && grep -qiE '^cache-control:.*no-store' <<<"$headers" && ! grep -qiE '^content-type:.*html' <<<"$headers"
}
# (the same wait: a location that has not got the new Worker yet answers the old way)
waited=0
until missing_ok || [ "$waited" -ge "$FILES_WAIT" ]; do
  sleep 10
  waited=$((waited + 10))
done
if ! missing_ok; then
  echo "$site$missing is not a 404 that is kept out of caches, after ${waited}s:" >&2
  head -8 <<<"$headers" >&2
  status=1
fi
[ $status = 0 ] && echo "The live site runs ${expected:0:12} and answers."
exit $status
