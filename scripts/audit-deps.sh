#!/usr/bin/env bash
# Checks on the npm packages that do not change with the date (`just audit`, which `just lint` runs;
# docs/CI.md):
# - Every package in the lockfile comes from the npm registry, with a sha512 hash
#   (scripts/check-lockfile.sh)
# - Every package is the one the registry signed, and where it publishes provenance (which repository
#   and build made it), that is genuine: not a tarball changed after publishing
# The registry sometimes answers its attestations endpoint with something that is not JSON ("OK"), and `npm audit
# signatures` then fails with FETCH_ERROR, on one package or another, for a run and not the next (three times in a row on one
# pull request, 10 Dec 2026). That says nothing of the packages, so it is tried again, a few times: only that error, and a
# signature or provenance that is wrong is a failure at once, and so is a registry that never answers.
# Known advisories are not here: a new one fails with no change of ours, so they are their own check
# (`just advisories`, scripts/advisories.sh, the Advisories workflow)
set -euo pipefail
cd "$(dirname "$0")/.."

scripts/check-lockfile.sh

attempts=${AUDIT_SIGNATURES_ATTEMPTS:-4}
delay=${AUDIT_SIGNATURES_DELAY:-5}
for ((attempt = 1; attempt <= attempts; attempt++)); do
  status=0
  output=$(npm audit signatures 2>&1) || status=$?
  printf '%s\n' "$output"
  if ((status == 0)); then exit 0; fi
  if [[ $output != *FETCH_ERROR* ]]; then exit "$status"; fi
  if ((attempt < attempts)); then
    echo "The registry did not answer in a way npm could read (attempt $attempt of $attempts): trying again in $((delay * attempt)) s" >&2
    sleep $((delay * attempt))
  fi
done
echo "The registry did not answer in a way npm could read, $attempts times: the signatures could not be checked" >&2
exit 1
