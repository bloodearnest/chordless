#!/usr/bin/env bash
# The smoke test (scripts/ci/smoke.sh), run against the build in dist/ as `just preview-built` serves it (the Worker and the
# assets, as a deploy ships them), so that a change to the Worker or the app that the smoke test would fail is found by
# the pull request's checks, not by a deploy that rolls itself back (docs/CI.md). Builds first, and
# checks the size of the build's JavaScript.
# Needs a .dev.vars (scripts/ci/fake-dev-vars.sh makes one). Usage: just smoke [port]
# (a free port unless one is given: another worktree's run may be serving its own build)
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

port=${1:-$(node scripts/free-port.ts)}
just build >/dev/null || exit 1
hash=$(node scripts/build-hash.ts) || exit 1
just verify-build "$hash" || exit 1
node scripts/bundle-size.ts || exit 1
CLIENT_VERSION=$(node scripts/client-release.ts preview) || exit 1
just check-client-bundle || exit 1
export CLIENT_VERSION

# The tables the Worker reads, in the local Cloudflare D1 database the preview uses (the migrations, again and again
# harmless): the share check needs them
just db-preview >/dev/null || exit 1

log=$(mktemp)
# In a process group of its own: the server is just's child's child's, and stopping `just` alone leaves it running
setsid just preview-built "$port" >"$log" 2>&1 &
server=$!
trap 'kill -- "-$server" 2>/dev/null; wait "$server" 2>/dev/null; rm -f "$log"' EXIT

for _ in $(seq 1 60); do
  curl -fsS --max-time 2 "http://localhost:$port/version.json" >/dev/null 2>&1 && break
  kill -0 "$server" 2>/dev/null || { echo "The preview server stopped:" >&2; cat "$log" >&2; exit 1; }
  sleep 1
done

# Nothing to wait for here: there is one server, with the new build from the start
SMOKE_FILES_WAIT=0 scripts/ci/smoke.sh "$hash" "http://localhost:$port"
status=$?
[ $status = 0 ] || { echo "--- the preview server's log:" >&2; tail -30 "$log" >&2; }
exit $status
