#!/usr/bin/env bash
# A Claude Code PreToolUse hook (.claude/settings.json): refuses `git push` and `gh pr create` until `just ci` has passed on the commit
# being sent (docs/CI.md). `just ci` leaves the commit's SHA in `ci-passed` in the checkout's git directory when it passes with nothing
# uncommitted; a new commit makes the stamp stale. A change that is only notes or settings of the repository (docs/, Markdown at the
# root or in infra/, TODO, .agent-vm/, .github/) goes without it, though CI checks some of those (docs/CI.md);
# but one with a workflow, or anything else in .github/ that is not Markdown, needs `just lint-actions` to have passed on it, which leaves
# `lint-actions-passed` in the same way. Exit 2 refuses, and what is on stderr is what Claude is told.
set -uo pipefail

command=$(jq -r '.tool_input.command // empty' 2>/dev/null)
# (a command starts a line or follows ; & | or ( : the words inside a quoted text or a message are not a push)
if ! grep -Eq '(^|[;&|(])[[:space:]]*(git( +-[^ ]+( +[^ -][^ ]*)?)* +push|gh +pr +create)( |$)' <<<"$command"; then
  exit 0
fi

head=$(git rev-parse HEAD 2>/dev/null) || exit 0
passed() {
  local stamp
  stamp=$(git rev-parse --git-path "$1-passed")
  [ -f "$stamp" ] && [ "$(cat "$stamp")" = "$head" ]
}
passed ci && exit 0

base=$(git merge-base HEAD origin/main 2>/dev/null || true)
if [ -n "$base" ]; then
  changed=$(git diff --name-only "$base" HEAD)
  if [ -n "$changed" ] && ! grep -Evq '^(docs/|\.github/|\.agent-vm/|TODO$|[^/]+\.md$|infra/.*\.md$)' <<<"$changed"; then
    if ! grep -E '^\.github/' <<<"$changed" | grep -Evq '\.md$' || passed lint-actions; then
      exit 0
    fi
    echo "Not sent: this changes .github/, and \`just lint-actions\` has not passed on this commit (${head:0:8}). Run it (mise exec -- just lint-actions), fix what fails, and send again. A new commit needs a new run." >&2
    exit 2
  fi
fi

echo "Not sent: \`just ci\` has not passed on this commit (${head:0:8}). Run it (mise exec -- just ci), read every step's result, fix what fails, and send again. A new commit needs a new run." >&2
exit 2
