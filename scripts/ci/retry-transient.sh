#!/usr/bin/env bash
# Run a command, and run it again if it failed for a reason that a minute later may not: Cloudflare's API saying "try again
# later" (on 2026-12-17 a deploy failed with "binding DB of type d1 failed to generate. Please try again later [code: 10021]",
# the build good), a 5xx, a dropped connection. A failure that would be the same again (a config that is wrong, a secret that is
# not there, a test that fails) is not run again: it fails at once, as it did, with the command's own exit status.
# The command's output is shown as it comes, every time.
# Usage: scripts/ci/retry-transient.sh <command> [arguments...]
#   RETRY_ATTEMPTS        how many times it may be run in all (default 3)
#   RETRY_PAUSE_SECONDS   the pause before the second run; the third waits twice as long (default 30)
set -uo pipefail

attempts=${RETRY_ATTEMPTS:-3}
pause=${RETRY_PAUSE_SECONDS:-30}
# What the failures that go away say. Words, not Cloudflare's codes: a code is not known to be one until it has been seen.
transient='try again later|temporarily unavailable|internal server error|bad gateway|service unavailable|gateway time-?out|too many requests|fetch failed|socket hang up|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|network error'

out=$(mktemp)
trap 'rm -f "$out"' EXIT

attempt=1
while :; do
  "$@" 2>&1 | tee "$out"
  status=${PIPESTATUS[0]}
  [ "$status" -eq 0 ] && exit 0
  if [ "$attempt" -ge "$attempts" ] || ! grep -qiE "$transient" "$out"; then
    [ "$attempt" -ge "$attempts" ] && grep -qiE "$transient" "$out" && echo "::error::Failed $attempt times, each for a reason that may pass: giving up" >&2
    exit "$status"
  fi
  wait=$((pause * attempt))
  echo "::warning::Attempt $attempt of $attempts failed for a reason that may pass (exit $status): trying again in ${wait}s"
  sleep "$wait"
  attempt=$((attempt + 1))
done
