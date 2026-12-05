#!/usr/bin/env bash
# Whether this run is the one to deploy (.github/workflows/deploy.yml): writes `deploy=true` or `deploy=false` to $GITHUB_OUTPUT (stdout outside a workflow)
# (and says why on a notice). A run is not, when main has moved on by a change that starts a run of its own, as that
# run deploys the newer build and this one must not put an older over it. A push of only docs/ and TODO starts no run
# (paths-ignore in deploy.yml, in step with scripts/ci/changes.sh), so main moving on by those alone is not a reason
# to skip: nothing else would deploy this commit. Usage: scripts/ci/is-newest.sh <repository> <sha>
set -uo pipefail

repository=${1:?owner/name}
sha=${2:?commit}

result() { echo "deploy=$1" >>"${GITHUB_OUTPUT:-/dev/stdout}"; }

head=$(git ls-remote "https://github.com/$repository" refs/heads/main | cut -f1)
if [ -z "$head" ] || [ "$head" = "$sha" ]; then
  result true
  exit 0
fi
# The files that differ between this commit and main now (the compare API lists up to 300; a range with more
# than that is a lot of change, and counts as newer)
if ! files=$(gh api "repos/$repository/compare/$sha...$head" --paginate --jq '.files[].filename' 2>/dev/null); then
  # Cannot tell: deploying is the safe side (the live-hash check skips a build the site already runs)
  echo "::notice::Could not compare ${sha:0:7} with main (${head:0:7}): deploying it"
  result true
  exit 0
fi
if grep -qvE '^(docs/|TODO$)' <<<"$files"; then
  echo "::notice::main has moved on to ${head:0:7}: not deploying ${sha:0:7}"
  result false
else
  echo "::notice::main has moved on to ${head:0:7} by notes only, which start no run: deploying ${sha:0:7}"
  result true
fi
