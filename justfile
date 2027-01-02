# Chordless development commands

# Every recipe runs under the tools pinned in mise.toml (Node, shellcheck, terraform, ...), whichever shell `just` was started from
# (scripts/just-shell.sh; not in CI, which has the tools its job installed): a shell that is not mise-activated had the system's
# Node, and `node:sqlite` there ignored the limits that make the tests as strict as D1 (tests/d1-db.ts)
set shell := ["scripts/just-shell.sh"]

# CI's Windows job runs recipes with the runner's Git Bash, as Linux and macOS do with sh
set windows-shell := ["bash", "-c"]

# Default recipe - show available commands
default:
    @just --list

# Run all tests: node and browser unit (Web Test Runner) in the background, while the Help pictures
# are retaken and then Playwright runs (scripts/test-all.sh); then check the coverage
test: && coverage-check
    scripts/test-all.sh

# Compare the charts made from lead sheets with SongSelect's ChordPro, over a folder of exports (the data folder's test-data/export/, unless another is given): before and after a change to how a chart
# is made (docs/DERIVED_CHARTS.md, "The audit"). It says what is new; --all what is known too, --accept takes what there is as known
chart-audit *args:
    @node scripts/chart-audit.ts {{args}}

# Add a line to the log of what the tests catch, one file for every worktree (docs/TESTING.md); with nothing, say where it is
test-catch entry="":
    @node scripts/test-catch.ts {{quote(entry)}}

# Where the backups, real charts and emails, and the preview's export are kept: one folder for every worktree (docs/DATA_FOLDER.md)
data-dir:
    @node scripts/data-dir.ts

# Move what the worktrees of this clone each kept of their own to that folder; says what it would do, and does it with --apply
gather-data *args:
    @node scripts/gather-data.ts {{args}}

# A tidy-up for now and then: fast-forward the primary checkout's main to origin, and list the worktrees
# and branches whose PR has merged (`just wrap-up --prune` removes them). Run it in your own shell
wrap-up *args:
    scripts/wrap-up.sh {{args}}

# Run browser unit tests, optionally just some files: just test-unit tests/db.test.ts
# (a full run also measures coverage, and how long each file takes)
test-unit *args:
    @echo "Running browser unit tests with Web Test Runner..."
    @{{ if args == "" { "FILE_TIMES=1 npm run test:web -- --coverage" } else { "npm run test:web -- " + args } }}

# Regenerate the internal Worker API description
openapi:
    node scripts/openapi.ts
    npx @biomejs/biome format --write docs/openapi.json src/js/account/api-types.ts

# Check the internal API against a local Git revision, without fetching
openapi-compat base="origin/main":
    @sha=$(git rev-parse --verify --end-of-options {{quote(base)}}'^{commit}') && { node scripts/openapi-major.ts "$sha" || \
      oasdiff breaking --allow-external-refs=false --fail-on ERR --severity-levels scripts/oasdiff-severity.txt "$sha:docs/openapi.json" docs/openapi.json; }

# Check the candidate Worker against successful client releases and rollback targets.
released-api $channels="":
    @read -ra versions <<<"$channels"; refs=$(node scripts/released-api.ts "${versions[@]}") && \
      while read -r ref; do [ -z "$ref" ] || just openapi-compat "$ref" || exit 1; done <<<"$refs"

# Check the downloaded artifact before assigning a release number.
verify-build hash dist="dist":
    @node scripts/build-hash.ts --verify {{quote(hash)}} {{quote(dist)}}

# Inventory the stamped client locally. Only the deploy stages it in R2.
check-client-bundle:
    @node scripts/client-bundle.ts check

stage-client-bundle:
    @node scripts/client-bundle.ts stage

# Preview the committed release notes since the last successful publication.
release-notes:
    node scripts/client-release.ts notes

# Draft Stable notes from two published CalVers, including all intervening merges.
stable-draft previous candidate:
    @node scripts/client-release.ts draft {{quote(previous)}} {{quote(candidate)}}

# Exercise each published sync client against the candidate Worker.
released-sync $channels="":
    @read -ra versions <<<"$channels"; node scripts/released-sync.ts "${versions[@]}"

# Rehearse a channel split with published CalVers, without moving any releases.
check-channels $beta $stable $previous *$rollback:
    @just released-api "${beta:?} ${stable:?} ${previous:?} $rollback"
    @just released-sync "$beta $stable $previous $rollback"

# (`just lint` stops at the audit without the network: run this, not its steps by hand)
# Biome, the TypeScript projects, knip and wrangler.toml: the lint checks that need no network. Run it while working
check:
    node scripts/openapi.ts --check
    @echo "Running Biome check..."
    npx @biomejs/biome check --error-on-warnings --max-diagnostics=none .
    @echo "Running the TypeScript check..."
    npx tsc -b
    @echo "Running knip (unused files, exports and dependencies)..."
    npx knip --no-progress
    @echo "Running knip on what ships and the scripts alone (a file that only tests use)..."
    npx knip --no-progress --production --include files
    @echo "Checking wrangler.toml (a warning fails)..."
    scripts/lint-wrangler.sh

# Lint everything: `check`, and the Terraform stacks, the workflows and the npm packages
lint: check lint-infra lint-actions audit

# Check the Terraform stacks: format and validity, no credentials needed (CI runs it when infra/ changes)
lint-infra:
    @echo "Checking the Terraform stacks (format, validity)..."
    scripts/infra-check.sh lint

# Check the GitHub workflows: arbitre (with shellcheck), and zizmor's security audits, which
# include that every pinned action's SHA is on a branch or tag of its repository (docs/CI.md)
lint-actions:
    @echo "Checking the GitHub workflows (arbitre, zizmor)..."
    scripts/lint-actions.sh
    @# (for scripts/require-ci.sh, which asks for it when only .github/ changed; not with uncommitted changes, as `ci`)
    @[ -n "$(git status --porcelain)" ] || git rev-parse HEAD > "$(git rev-parse --git-path lint-actions-passed)"

# Check the npm packages: the lockfile's sources and hashes, and the registry's signatures and provenance
# (scripts/audit-deps.sh)
audit:
    @echo "Checking the npm packages (lockfile, signatures)..."
    scripts/audit-deps.sh

# Known advisories: none high or critical in a production dependency with a fix over a week old (the
# dev tools' are listed, not failed). Apart from `lint` because a new advisory fails it with no
# change of ours: the Advisories workflow runs it daily (docs/CI.md)
advisories:
    @echo "Checking the production dependencies for known advisories..."
    node scripts/audit-deps.ts

# DAST: ZAP's passive baseline scan of a site (needs Docker), as CI runs weekly: just zap
# http://localhost:8788 scans `just preview`. The report is left in zap-report/ (docs/CI.md)
zap target="https://chordless.app":
    scripts/zap-baseline.sh {{target}}

# The GitHub environments have the secrets the workflows use, by name (docs/CI.md)
check-gh-secrets:
    node scripts/check-gh-secrets.ts

# The checks to pass before pushing a branch: what CI's Linux jobs run, in order, but for the performance check and the end-to-end
# tests that are not of the production build, which are left to the pull request (docs/CI.md). Writes no file in the repository
ci: (run-ci "most")

# All that CI's Linux jobs run, for a change that could break anything (docs/CI.md). The WebKit and Windows jobs are `just test-e2e webkit|msedge`
ci-full: (run-ci "all")

[private]
run-ci what:
    #!/usr/bin/env bash
    set -euo pipefail
    state() { git status --porcelain; git diff | git hash-object --stdin; }
    before=$(state)
    # Recipes with optional arguments need their own invocation.
    just lint
    just openapi-compat
    just released-api
    just release-notes
    just released-sync
    just test-node
    just test-unit
    just coverage-check
    just smoke
    if [ {{what}} = all ]; then
        just performance
        just test-e2e chromium
    else
        just test-e2e chromium --project=built
    fi
    if [ "$(state)" != "$before" ]; then
        echo "The checks changed files in the repository, which CI's must not:"
        git status --short
        exit 1
    fi
    # Passed: say so for this commit, which scripts/require-ci.sh (the hook on `git push` and `gh pr create`) asks for.
    # Not with uncommitted changes: it was not these commits that were checked.
    if [ -n "$(git status --porcelain)" ]; then
        echo "Passed, but with uncommitted changes, so the commit is not marked as checked: commit them and run it again."
    else
        git rev-parse HEAD > "$(git rev-parse --git-path ci-passed)"
        echo "Passed on $(git rev-parse --short HEAD)."
    fi

# Format project files with Biome
format:
    @echo "Formatting with Biome..."
    npx @biomejs/biome format --write .

# Coverage of the app's code by the node and browser unit tests together: a summary, the files with
# the most missing, and a failure if any file has more missing than docs/coverage-floor.json allows
# (it lowers the floor when coverage goes up). Detail of one file: node scripts/coverage.ts src/js/db.ts
# The browser report alone is in coverage/index.html
coverage: test-node test-unit coverage-check

# Draw the D1 schema from the migrations, the ones from NNNN on marked as new or changed (docs/SCHEMA_RULES.md, "The diagram")
schema-diagram since:
    node scripts/schema-svg.ts docs/D1_SCHEMA_{{since}}.svg --since {{since}}

# Check the coverage left by the last full node and browser unit runs (`just test` does it)
coverage-check:
    node scripts/coverage.ts

# Coverage is of worker/src and of the src/ code they run, which `just coverage` adds to the browser suites
# Replay the weekly generated cases with the seed in the job summary
test-fuzz seed:
    #!/usr/bin/env bash
    set -euo pipefail
    export CHORDLESS_FUZZ_SEED="{{seed}}" CHORDLESS_SEARCH_SEED="{{seed}}"
    files=$(grep -lE 'CHORDLESS_(FUZZ|SEARCH)_SEED' tests/*.node.test.ts)
    just test-node $files
    just test-unit tests/*-model.test.ts

# Run the node tests (the workers, email and share code), or only the files given with no coverage: just test-node tests/trace.node.test.ts
test-node *args:
    @mkdir -p .stats
    if [ -n "{{args}}" ]; then node --test --test-concurrency="$(node scripts/test-workers.ts)" {{args}}; else node --test --test-concurrency="$(node scripts/test-workers.ts)" --experimental-test-coverage --test-coverage-include='worker/src/**' --test-coverage-include='src/**' --test-reporter=spec --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=.stats/node.lcov "tests/*.node.test.{js,ts}"; fi

serve:
    npm run dev

# Make the tables of the register of teams (migrations/) in the local database that `just serve` uses;
# do it once, and again when a migration is added. Without them the Worker carries on and logs that the
# register could not be written. (The dev server's root is src/, so its local database is in src/.wrangler/state:
# wrangler is told to use that one, not the .wrangler/state of the top level)
db-local:
    npx wrangler d1 migrations apply DB --local --env dev --persist-to src/.wrangler/state

# A copy of the register of teams' database (members' addresses and all) before a migration changes it:
# run it before merging a pull request that adds a file to migrations/, as the deploy applies it by itself
# (docs/MIGRATIONS.md, "Backing up first"). Needs a Cloudflare login (wrangler login, or a token in the
# environment). It goes in the data folder (docs/DATA_FOLDER.md): it holds email addresses, so it is never committed or uploaded.
db-backup:
    @dir="$(node scripts/data-dir.ts)/backups" && mkdir -p -m 700 "$dir" && \
      npx wrangler d1 export chordless-teams --remote --output "$dir/chordless-teams-$(date -u +%Y%m%dT%H%M%SZ).sql"

# A copy of everything Chordless holds on the server, on this computer (docs/BACKUP.md): the database as SQL, and every
# object in the R2 bucket (song charts, PDFs, pads), kept by key and never deleted from the copy. Read-only on the server.
# Ends by checking it is whole. The bucket needs a Cloudflare token (CLOUDFLARE_API_TOKEN, or the file .cloudflare-token),
# the database `wrangler login` or a token with D1 (as `just db-backup`).
# It goes in the data folder (docs/DATA_FOLDER.md): it holds people's addresses and charts, so it is never committed or uploaded.
backup:
    node scripts/backup.ts

# The same, for trying live sync (docs/LIVE_SYNC.md): the Worker is its own process (wrangler dev), as the
# Vite plugin cannot pass WebSockets to it. Slower to start and heavier; `just serve` is for everything else
serve-live:
    scripts/serve-live.sh

# Build the app and the Worker into dist/
build:
    npm run build

# Measure the public home page as served by Cloudflare (docs/CI.md)
lighthouse:
    node scripts/lighthouse.ts

# Measure offline navigation (docs/CI.md)
performance: build
    node scripts/performance.ts

# Build, and serve the build in dist/ on port 8788 (or the port given)
preview port="8788": build (preview-built port)

# Serve the build already in dist/ (the Worker and the assets, as a deploy ships them); fails if the port is taken
preview-built port="8788":
    npm run preview -- --port {{port}} --strictPort

# Make the tables of the Cloudflare D1 database (migrations/) in the local one that the build's preview uses: the
# production configuration's, not `just db-local`'s (the dev server runs wrangler.toml's [env.dev], with a database of its own)
db-preview:
    npx wrangler d1 migrations apply DB --local --persist-to src/.wrangler/state

# The smoke test of a deploy (scripts/ci/smoke.sh), run on a local preview of the build, as CI does (docs/CI.md).
# Needs a .dev.vars: `just setup` makes one (scripts/ci/fake-dev-vars.sh)
smoke port="":
    scripts/ci/smoke-local.sh {{port}}

# Write .dev.vars for local development from gcloud and Terraform (docs/ENVIRONMENTS.md)
dev-vars:
    node scripts/dev-vars.ts

# Before a deploy: the Terraform stacks match what is real, and the production Worker has its
# secrets (needs gcloud and CLOUDFLARE_API_TOKEN: infra/README.md; INFRA_DRIFT_SKIP="cloudflare" leaves a stack out)
predeploy:
    scripts/infra-check.sh drift
    node scripts/check-prod-secrets.ts

# Terraform on one stack of infra/ by hand, with its credentials (scripts/tf.sh; infra/README.md):
# just tf google-ci plan
tf stack *args:
    scripts/tf.sh {{stack}} {{args}}

deploy: predeploy
    npm run deploy

# Serve a branch (a worktree is made if it has none) at the machine's tailnet address, one at a time, to try it
# from a phone (docs/PREVIEWS.md)
branch-preview branch:
    scripts/preview.sh start {{branch}}

# Stop serving the preview
branch-preview-stop:
    scripts/preview.sh stop

# What the preview is serving, and where
branch-preview-status:
    scripts/preview.sh status

# Seed the preview's database from this machine's dev one (.wrangler/state); --force replaces an existing one
branch-preview-snapshot *args:
    scripts/preview.sh snapshot {{args}}

# Keep the same URL: browser data (IndexedDB, sign-in) is tied to that origin.
# Expose local server via Tailscale Funnel on https://<machine>.<tailnet>.ts.net (port 443)
funnel:
    @tailscale funnel status 2>/dev/null | grep -q "8787" \
        && tailscale funnel status \
        || sudo tailscale funnel --bg 8787

# Retake the pictures the Help pages show (public/help/), from the real app, light and dark, so they
# follow how the controls look. `just test` does it: commit what changes
help-images:
    npx playwright test --config=playwright.help-images.config.ts

# Run browser tests with Playwright (headless), optionally with files/options: just test-browser-headless tests/live.playwright.ts --repeat-each=5
test-browser-headless *args:
    @echo "Running browser tests with Playwright..."
    @if [ ! -d "node_modules" ]; then echo "Installing dependencies..."; npm install; fi
    npx playwright test {{args}}

# Run the Playwright tests in one browser, chromium, webkit (Safari's engine), or chrome or msedge
# (Google's or Microsoft's own, as installed), as CI does (the local D1 database is made first, so that
# the Worker's queries have their tables on a fresh runner): just test-e2e webkit tests/app.playwright.ts
test-e2e browser *args: db-local
    CHORDLESS_BROWSER={{browser}} npx playwright test {{args}}

# Windows CI's two Edge shards. Only the second needs the production build.
test-edge-shard shard *args:
    #!/usr/bin/env bash
    set -euo pipefail
    list=scripts/ci/edge-first.txt
    case {{quote(shard)}} in
        1) just test-e2e msedge --project=msedge --test-list="$list" {{args}} ;;
        2) just test-e2e msedge --test-list-invert="$list" {{args}} ;;
        *) echo 'Choose Edge shard 1 or 2' >&2; exit 1 ;;
    esac

# Run the browser tests in WebKit (Safari's engine) instead of Chromium; opt-in, as it is slow: just test-webkit tests/app.playwright.ts
test-webkit *args:
    @if [ ! -d "node_modules" ]; then echo "Installing dependencies..."; npm install; fi
    npx playwright test --project=webkit --project=built-webkit {{args}}

# Run browser tests with Playwright UI
test-browser-ui:
    @echo "Running browser tests with Playwright UI..."
    @if [ ! -d "node_modules" ]; then echo "Installing dependencies..."; npm install; fi
    npx playwright test --ui

# Run browser tests in headed mode (visible browser)
test-browser-headed:
    @echo "Running browser tests in headed mode..."
    @if [ ! -d "node_modules" ]; then echo "Installing dependencies..."; npm install; fi
    npx playwright test --headed

# First-time setup, and in every new git worktree: the locked npm dependencies (`npm ci`), Chromium for the browser tests, and
# a .dev.vars of made-up values for `just smoke` and the tests (one already there, such as `just dev-vars` wrote, is left alone)
setup: install-playwright
    scripts/ci/fake-dev-vars.sh

# Install WebKit for `just test-webkit` (on Linux, add --with-deps for the system libraries; needs sudo)
install-webkit:
    npx playwright install webkit

# Install Playwright and browsers
install-playwright:
    @echo "Installing the locked dependencies..."
    npm ci
    @echo "Installing Chromium browser..."
    npx playwright install chromium

# One church from the latest backup, written into the LOCAL database and bucket that `just serve` uses, so its real songs,
# setlists, teams and people can be tried on this computer (docs/BACKUP.md, "Trying the data locally"). Never touches the
# remote ones. Run `just db-local` first. Which church: `just clone-church --church "St Mark"` (not needed if there is one)
clone-church *args:
    node scripts/clone-church.ts {{args}}
