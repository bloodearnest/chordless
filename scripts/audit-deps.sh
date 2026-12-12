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
#
# A pass is remembered for the lockfile it was for (a stamp holding the hash of package-lock.json, in `$AUDIT_SIGNATURES_STAMP`,
# by default ~/.cache/chordless/npm-signatures-verified; CI keeps that directory in a cache, docs/CI.md). The signatures of a
# published package do not change, so the same lockfile is not asked of the registry again, which is what a registry that answers
# `OK` to the attestations of one package for a quarter of an hour (11 and 12 Dec 2026, from GitHub's runners and not from a
# laptop) cannot then fail. A lockfile that changed has another hash, and is checked in full.
set -euo pipefail
cd "$(dirname "$0")/.."

scripts/check-lockfile.sh

stamp=${AUDIT_SIGNATURES_STAMP:-${XDG_CACHE_HOME:-$HOME/.cache}/chordless/npm-signatures-verified}
# (sha256sum is GNU's; a Mac has shasum)
lock=$( (sha256sum package-lock.json 2>/dev/null || shasum -a 256 package-lock.json) | cut -d' ' -f1)
if [[ -f $stamp && $(<"$stamp") == "$lock" ]]; then
  echo "npm audit signatures: this package-lock.json was verified before: not asked of the registry again"
  exit 0
fi
verified() {
  mkdir -p "$(dirname "$stamp")"
  printf '%s' "$lock" >"$stamp"
  exit 0
}

attempts=${AUDIT_SIGNATURES_ATTEMPTS:-4}
delay=${AUDIT_SIGNATURES_DELAY:-5}
for ((attempt = 1; attempt <= attempts; attempt++)); do
  status=0
  output=$(npm audit signatures 2>&1) || status=$?
  printf '%s\n' "$output"
  if ((status == 0)); then verified; fi
  if [[ $output != *FETCH_ERROR* ]]; then exit "$status"; fi
  if ((attempt < attempts)); then
    echo "The registry did not answer in a way npm could read (attempt $attempt of $attempts): trying again in $((delay * attempt)) s" >&2
    sleep $((delay * attempt))
  fi
done
echo "The registry did not answer in a way npm could read, $attempts times: the signatures could not be checked" >&2
exit 1
