#!/usr/bin/env bash
# Whether migrations/ may hold one that the live Cloudflare D1 database has not had, for a deploy of the build that is live already
# (.github/workflows/deploy.yml): `true` where a file of it differs from the commit the live build was made of, or that cannot be told. A
# migration alone changes no build, so nothing else would apply it (0041, 2026-12-29: merged, a green deploy, and not applied). It may say
# `true` again until the next build, which does nothing: only what is not applied is applied.
# Usage: scripts/ci/migrations-changed.sh [site]
set -uo pipefail

site=${1:-https://chordless.app}
commit=$(curl -fsS --max-time 20 -H 'Cache-Control: no-cache' "$site/version.json?$(date +%s)" 2>/dev/null |
  jq -er '.client.commit // empty' 2>/dev/null)
if [[ "$commit" =~ ^[0-9a-f]{40}$ ]] && git diff --quiet "$commit" HEAD -- migrations 2>/dev/null; then
  echo false
else
  echo true
fi
