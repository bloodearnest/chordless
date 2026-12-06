#!/usr/bin/env bash
# The shell `just` runs each recipe line with (the justfile's `set shell`): under the tools pinned in mise.toml when mise is
# here, so a shell that is not mise-activated does not run the recipes on the system's Node. In CI it is plain bash: each job puts
# on the PATH exactly the tools it installed, and `mise exec` would install the rest (docs/CI.md).
set -eu
if [ -z "${CI:-}" ] && command -v mise >/dev/null 2>&1; then
  exec mise exec -- bash -cu "$@"
fi
exec bash -cu "$@"
