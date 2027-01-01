# CI and pull requests

Changes reach `main` through pull requests, checked by GitHub Actions. Each check is a `just` recipe,
so what CI runs can be run, and fixed, locally.

## How a change gets to main

1. Work on a branch (`<agent>/<topic>`, in a worktree of its own when several agents work at once).
   Commit as you go, one logical step per commit.
2. Before asking for review: run `just ci` on the commits being submitted, then push the branch.
   Open the pull request with `gh pr create`, using the template (ready for review; a draft only for a spike).
   For an agent this is enforced: `just ci` leaves the commit's SHA in `ci-passed` in the checkout's git directory when it passes
   with nothing uncommitted, and a Claude Code hook (`.claude/settings.json`, `scripts/require-ci.sh`) refuses `git push` and
   `gh pr create` while the stamp is not this commit's (a new commit needs a new run). A change that touches only `docs/`,
   `.github/`, `.agent-vm/`, `TODO`, or Markdown at the root or in `infra/` goes without. But one that touches `.github/` (other than its
   Markdown) needs `just lint-actions` to have passed on the commit, which leaves its own stamp, `lint-actions-passed`. (CI does check root
   Markdown and `docs/openapi.json`, below: run `just check` for the API contract before pushing.) The hook is a guard against
   skipping the run, not a substitute for reading its result.
3. The pull request needs `ci-ok` to pass, CodeQL's findings below the ruleset's thresholds, and the
   approvals the ruleset asks for. It need not be up to date with `main` (that would cost another run of
   CI per merge): the checks on `main` after a merge, which the deploy waits for, catch what slips in. It is merged with **Create a merge commit**: no rebase or squash. "Enable auto-merge"
   on a pull request merges it when all that is so.
4. Deploys are `.github/workflows/deploy.yml` (on every push to `main`, and by hand; below), or still `just deploy` from a laptop.

The rules are in Terraform (`infra/github/`), and no one bypasses them, the owner included. To get out
of a CI that cannot pass, set the ruleset's `enforcement = "disabled"` there and apply.

Merge commits preserve the original commit SHAs. For a stack, target each PR at the branch below it
and merge from the bottom up. GitHub retargets dependent PRs when their base branch is deleted;
otherwise change their base to `main` after the lower PR lands. Do not rebase or update the upper
branches just because a lower PR merged: their commits and existing checks remain intact. Changes
to an underlying branch or merge conflicts can still require an update and fresh checks. Changing a
PR's base does not itself trigger this repository's CI (`pull_request` uses the default opened,
synchronize and reopened events). The checks on `main` before deployment still run after merges.

To switch an existing repository, first apply the `main` ruleset change (allow `merge`, remove linear
history), then enable merge commits and disable rebase merging in GitHub's repository settings.
The repository merge settings are intentionally in Terraform's `ignore_changes`: applying Terraform
alone does not change them. Its GraphQL check will report drift until GitHub matches `main.tf`.
Update any already-enabled auto-merge requests to use merge commits too.

## The checks (`.github/workflows/ci.yml`)

| Job | Runs on | Recipe | Waits for |
|---|---|---|---|
| Lint | Linux | `just lint` (Biome, tsc, knip, wrangler, Terraform, arbitre, zizmor, `just audit`: lockfile and signatures) and `just openapi-compat HEAD^1` ([API compatibility](API.md#checking-changes-against-older-clients)) | - |
| Node tests | Linux | `just test-node` | - |
| Unit tests | Linux, Chromium | `just test-unit` | - |
| Coverage | Linux | `just coverage-check`, on the two runs' reports | node, unit |
| End to end | Linux, Chromium (two shards) | `just test-e2e chromium` | - |
| End to end | Linux, WebKit (two shards) | `just test-e2e webkit` (advisory: a failure shows, and blocks nothing) | - |
| Performance | Linux, Chromium | `just performance` (offline speed) | - |
| Smoke test | Linux | `just smoke` (a local preview of the build, asked what a deploy's smoke test asks, and the size of its JavaScript) | - |
| End to end | Windows, Edge (two shards) | `just test-e2e msedge` | - |
| Advisories | Linux | `just advisories` (advisory: not in `ci-ok`) | only when `package-lock.json` changed |
| Terraform | Linux | `just lint-infra` | only when `infra/` changed |
| Changes | Linux | `scripts/ci/changes.sh` | - |
| `ci-ok` | | every job above passed or was skipped | all |

A pull request that changes only notes (`docs/` except `docs/openapi.json`, and `TODO`) skips every job but `Changes` and `ci-ok`:
nothing shipped is made from them. (Other Markdown, such as the READMEs, may ship, so it runs CI. A change to `docs/coverage-floor.json` alone is not checked until the next code change.) Runs with no base to compare, as on `main` before a deploy, always run everything.

`ci-ok` is the one required check, so jobs can be renamed, split or skipped without touching the
ruleset. The Windows end-to-end job is required too (it is in `ci-ok`'s `needs`). It is slow (4 to 6 minutes against
Linux's 2), so on a pull request it skips the tests tagged `@logic` (`--grep-invert @logic`): about half of them, the ones
that do not depend on the browser or the platform (`docs/TESTING.md`). So does WebKit. Chromium on Linux runs every test,
every time. The weekly run (Mondays, 06:00 UTC) and a run by hand run them all, so a break only they would catch is found
within a week.

**WebKit (Safari's engine) runs in two places** (decided 2026-12-23):

- **On every pull request, on Linux:** two shards in the `e2e-linux` matrix, with Playwright's build of WebKit for Linux. It
  always gets a runner. It is **advisory** while it is new there (`continue-on-error`): a failure shows on the pull request
  and does not stop a merge. Take that line out to make it required, once it has been steady.
  A job that runs out of its time is *cancelled*, not failed, and `ci-ok` does not let that pass: the steps that can hang have
  limits of their own, under the job's. What hung was the download of the 172 Ubuntu packages WebKit needs, from a mirror that is
  at times very slow (4 of the first 36 jobs took from 12 minutes to their whole 20): each try at it has a minute (1 to 3 seconds is usual), and the
  next goes on from there with another mirror (`scripts/ci/install-browser.sh`).
- **Every day, on a Mac:** `macos-webkit.yml`, every test, on `main`. It is what is nearest to Safari itself: Linux's build
  has other fonts, media and system parts. A break only a Mac shows is found within a day, after the merge. Its schedule
  (21:23 UTC) is early on purpose: in December 2026 GitHub started this repository's daily schedules 6 to 8 hours late, which makes
  it about 04:00, and of the 165 macOS attempts of 19 to 23 December, 64 got no machine but none of the 10 between 02:00 and
  12:59 UTC. If schedules start on time again, move it.

It was the Mac's job that ran on pull requests until then. GitHub is often short of Macs ("A job that never gets a runner",
below), so many pull requests ended with a failed run and no WebKit result at all.

**A deploy does not run them** (`deploy.yml` calls `ci.yml` with `slow-e2e: skip`, which leaves out the Windows and WebKit
jobs). The pull request has run both on this same tree, and a reusable workflow's caller waits for every job in it. Linux
Chromium, the unit and node tests, lint and the build still gate it. What this gives up is a break that only the merged
result shows, on WebKit or Edge only, seen at the next pull request, the daily or the weekly run, not before the deploy.

`just ci` runs the Linux jobs' checks in order, except two that are left to the pull request (decided 2027-01-01): the
performance check, whose timings only warn and mean little on a machine other agents are using, and the end-to-end tests, of which
it runs only those of the production build (`built.playwright.ts`). Those two were two thirds of its ten minutes. So:

- **Run the end-to-end tests of what you changed** yourself: `just test-e2e chromium tests/<file>.playwright.ts`.
- **Watch the pull request's checks after a push, until they are all done**, and fix what fails: some failures are only found there.
- `just ci-full` runs them all. Use it for a change that could break any page: navigation, the service worker, storage and sync,
  shared components or styles, or an upgrade of a dependency. Its stamp is the same as `just ci`'s.

Both fail if the checks changed any file. CI never writes to
the repository: it does not retake the Help pictures (fonts differ between machines; `just test` does) or
lower the coverage floor (`node scripts/coverage.ts --lower`, by hand).

How many Playwright workers each end-to-end job runs is set in `ci.yml` (`CHORDLESS_WORKERS`), from
how long the tests took (2026-10-25): Linux 2.0 minutes with three, 2.4 with two; macOS 3.8 with two,
4.8 with three (it has three processors; without the `@logic` tests); Windows 4.2 either way, so three. Locally it is one for
every two processors, and four at most (`docs/TESTING.md`). Linux Chromium and Windows Edge each run two parallel shards with three
workers per runner. Every scheduled shard must pass for `ci-ok`. To reproduce the first shard
on a pull request, use `CHORDLESS_WORKERS=3 just test-e2e chromium --shard=1/2` or
`CHORDLESS_WORKERS=3 just test-edge-shard 1 --grep-invert @logic`. For the weekly or manual
Edge selection omit `--grep-invert @logic`.

Edge splits by measured file time. Playwright runs the files in `scripts/ci/edge-first.txt` on
shard 1 and the inverse on shard 2. New files go to shard 2 automatically. Shard 1 selects only
the development project so it can skip the production build. In the five Windows PR runs
for #642–646, shard 1 took a median of 48 seconds longer than shard 2 in Playwright.
Moving chart annotations to shard 2 puts about 52% of the summed median file times on
shard 1, leaving room on shard 2 for the build and the switch to the production project.
To rebalance, sum case durations per file from several Windows runs, take each file's median
and move whole development files between the halves by editing the list. Check with `--list`
that the two selections together match `just test-e2e msedge --list` exactly once, with
and without the PR filter.

Both Chromium shards also run on deploy. The unit job saves the shared Linux cache, the first Edge shard
the Windows cache, and `webkit-cache.yml` WebKit's ("Caching", below).

The weekly schedule also runs `just test-fuzz` with a seed derived from the workflow run ID.
The job summary records the command to replay it. A rerun keeps the same seed. This job runs
outside `ci-ok` and any failure shows on the scheduled workflow.

On a failure, the end-to-end jobs keep the Playwright report and traces as an artifact for a week, and
the failing tests are marked on the pull request's diff. Each also lists, in its summary, the tests that
only passed on a retry (`scripts/flaky-summary.ts`, from the JSON report): `retries: 2` keeps one flaky
test from failing a run, and would hide it. Find out why each did, and log it (`just test-catch`, kind `flaky`: `docs/TESTING.md`).

### Performance budgets

Run `just performance` with Playwright Chromium installed and the usual local Worker configuration
(`scripts/ci/fake-dev-vars.sh` for a fresh checkout). The job builds the production app and serves it
on loopback. GitHub shows the samples, medians and budgets in the run summary. Download the
`performance` artifact within seven days for the offline results and summary. Locally these
are in `.stats/performance/`.

The **8-song setlist** represents a typical service. The **20-song setlist** checks how the
app scales. Each uses a fresh 390 × 844 Chromium profile with first-use setup answered. After
service worker activation the browser goes offline. The sample importer cycles through the four
bundled hymns with numbered titles so each entry has its own song record. All timed offline runs
use 4× CPU throttling on the measured page. These results describe a simulated workload in Chromium.
An iPad or a setlist containing lead sheets may behave differently.

- Three visits each measure navigation to the library view, a direct setlist reload, and
  opening the setlist from Home. The latter starts at the click. Both setlist timings end
  one animation frame after the first card has layout, an estimate of first paint.
  Three [speed tests](SPEED_TEST.md) record the time to draw and paint each song, including its
  transition, scrolling each for up to 300 ms. Each test reports its median, nearest-rank p95
  and worst song time, plus the percentage of frames taking at least 50 ms. With eight songs
  p95 is the maximum. The summary takes each metric's median across the three tests per size.
  The artifact keeps per-song results in `setlist-<size>-<run>.json`.
- On one open setlist Playwright uses the arrow keys to travel through the songs five times,
  alternating directions. Google's `web-vitals` measures Interaction to Next Paint (INP) over
  those inputs. This measures the first visual response, which can precede the end of a slide.
  Chromium collects garbage after each pass. The change in retained JavaScript heap between
  passes one and five compares the same song. A rise can include caches. Inspect all five values
  in `play-<size>.json` before concluding there is a leak.
- Once per size a second tab changes the first song's key. Time from receiving the change to
  displaying the transposed chord exercises the same redraw as sync, excluding network time.
  We also time hiding chords and collapsing a verse from the click. The first decrease in
  height and the end of the 350 ms animation have separate budgets. Chromium records the
  frame after each change so Playwright polling does not inflate the timings. See
  `timings-<size>.json` for individual setlist opens and edits. INP, heap growth and these edits have a single
  result per size. All other offline timings above come from three visits or tests.
- The size check, which the smoke test makes on its own build (`scripts/bundle-size.ts`), adds the gzip sizes of all JavaScript files under `dist/client/assets`, including
  lazy chunks. The initial 2,775 KiB cap allows about 5% growth from 2,637 KiB.

Both jobs gate `ci-ok`. A broken measurement fails the one, and a size overrun the other. The other budgets warn
while we collect runner results. The limits are in `scripts/performance.ts`. The offline
`budget` helper passes `warn` to `check`. After reviewing several runs, use `fail` for any metric
that should block a merge. Equality passes.
Review what grew before raising a limit.

### Production Lighthouse

Run `just lighthouse` with Chromium installed to measure the public, signed-out home page at
`https://chordless.app/`. Cloudflare serves the compressed files. Lighthouse simulates a mobile
connection and CPU in three fresh browser profiles. Each metric uses its own median.

The Deploy workflow calls `.github/workflows/measure-lighthouse.yml` after a real deploy and successful
smoke test. Skipped and rolled-back releases have no check. It runs in a separate job without
deployment credentials, outside the deployment lock, so neither a slow result nor a measurement
error can trigger rollback. It measures the site live when the job runs.

Production Lighthouse (`lighthouse.yml`) calls the same measurement workflow daily at 09:00 UTC
and on request from Actions. Both callers run their own export job in `production`. The reusable
workflow received an empty ingestion key when called from Deploy, so it only handles measurement
and report upload.

The summary shows
the samples, budgets and, on scheduled runs, the previous scheduled medians. Each `lighthouse`
artifact keeps the HTML and JSON reports, summary and `medians.json` for 30 days. Local reports
are in `.stats/lighthouse/`.

A score below 80, largest contentful paint above 2.5 s, total blocking time above 200 ms or
layout shift above 0.1 shows a warning in the report. Configure Honeycomb alerts on the medians
with the manual [Lighthouse alerts workflow](OBSERVABILITY.md#production-lighthouse). The thresholds in
`infra/honeycomb-alerts/lighthouse.json` are shared with the triggers. A slow result always
produces a trace and cannot fail CI. A broken measurement or export fails the scheduled or
manual monitor. Deploys remain independent of the monitor.

### A job that never gets a runner (`.github/workflows/rerun-unacquired.yml`)

The daily macOS job (`macos-webkit.yml`) runs on GitHub's arm64 pool, which is at times short of capacity (its own annotation says so).
A job that waits about 15 minutes for a runner is cancelled with "The job was not acquired by Runner of type
hosted even after multiple attempts", and the run then failed as a whole, because `ci-ok` counted it (a pull request has no macOS job now). That
says nothing of the code: on 2026-11-16 three of the day's attempts were lost to it, and a deploy was missed.
Over the 43 macOS attempts before that, 38 passed, none failed a test, and one was a capacity cancel (the
others were superseded by a newer push, or by hand).

When that run, or a CI run (for its Windows jobs), ends in failure, `rerun-unacquired.yml` runs `scripts/ci/rerun-unacquired.sh`, which
re-runs the failed jobs (`gh run rerun --failed`) **only if every job that failed or was cancelled, apart from
`ci-ok`, had no runner and carries that annotation**. It leaves alone:

- a **real failure**, or one beside a job that never got a runner (nothing is retried over a test that failed);
- a job cancelled by a **newer push** ("a higher priority waiting request") or **by a person**, which also had
  no runner;
- a run **not for the newest commit** of its pull request: the two share a concurrency group, so re-running
  the old one cancels the new one (this is also why you should not re-run an old run by hand after pushing);
- a run at **attempt 3**, so at most two re-runs. (A re-run started with the workflow's token should itself end
  with a `workflow_run` event, which is what makes the second one possible; if it does not, there is one retry.)

It also re-runs a run that the **watchdog** cancelled (below): its jobs are then cancelled with "canceled by
@github-actions", which a person's cancel, with their own name, is not.

**The watchdog** (`watch-runners` in `macos-webkit.yml`, "Watch for a runner", `scripts/ci/watch-unacquired.sh`) is there
so that a stuck job is retried in minutes and not after GitHub's own 15. A job that gets a runner does so in
seconds (34 of 38 macOS jobs: 6 s; four waited 5 to 10 minutes, and GitHub appears to try again about every 5).
There is no way to cancel or re-run one queued job, so the watchdog polls the run's jobs every 20 seconds and
**cancels the run only when all of this holds**, and has held for a minute (the instant between one job
finishing and the next starting looks the same):

- **no other job is running**, so nothing in progress is lost to the cancel: it waits for any other
  job to finish;
- **no job has failed** (a failed run is not retried, so there is nothing to gain);
- a job has been **waiting for a runner for at least three minutes** since it was queued.

It then says so in the run's summary, and the re-run above does the rest. It looks only at the run's own jobs,
does nothing at attempt 3, and always exits 0. It needs `actions: write`. Its cases, and the reason for each condition (take one away and a test
fails), are in `tests/flaky-summary.node.test.ts`. A cancel by the workflow's token does read as the re-run expects, and
a run was re-run by it to its third attempt (#729, #737). If the third gets no Mac either, the day's run fails and GitHub
emails so: it says nothing of the code, and the next day's asks again.

It checks out only the default branch and takes nothing from the run but its numbers and commit SHA, in `env`
(zizmor's `dangerous-triggers` is ignored for this one file, in `.github/zizmor.yml`, for that reason). It
always exits 0: it must never be what fails a run. The cases are tested in `tests/flaky-summary.node.test.ts`
with a fake `gh`.

It listens to the macOS run and to CI, not Deploy: a deploy has no job that waits for a scarce runner, and listening to
it only added a run of this workflow for every deploy. GitHub cannot filter `workflow_run` by conclusion, so every run that
finishes still makes one: "skipped" when the run passed, and "success" when it looked and found nothing to re-run (a real
failure, or a newer push).

**How it got here.** On 2026-11-23, when the shortage left merges waiting for an hour, the macOS job became advisory. On
2026-12-23, with runs on several pull requests failing after three attempts and no Mac, it left pull requests for a daily run, and WebKit on Linux
took its place there. That option had been turned down in November because a Mac had once caught a WebKit-only bug before a
merge (2026-10-22: going back twice quickly). A result on every pull request, from the same engine on Linux, was judged
worth more than a Mac's on some.

## Actions, and why so few

Workflows use only GitHub's own actions (`actions/*`), each pinned to a full commit SHA with its
version in a comment. Everything else is a script in `scripts/` or `scripts/ci/`: a third-party action
runs with the job's token and secrets, and a SHA pin alone does not prove the commit is one its
authors published (a fork's commit can be reached through the parent repository's name). So:

- GitHub refuses any action that is not GitHub's own or not pinned by SHA (`infra/github/`).
- `just lint-actions` runs arbitre (the workflows' syntax and expressions, with shellcheck on `run:` steps; what it leaves, and why, is in `.github/arbitre.yaml`) and zizmor, whose
  `impostor-commit` audit checks each pinned SHA is on a branch or tag of the action's own repository,
  and whose other audits catch template injection, broad permissions, credentials left in a checkout
  and cache poisoning.
- Dependabot proposes new versions (new SHAs) weekly, a week after their release.

The npm packages get the same care (`just audit`, `scripts/audit-deps.sh`): each must come from the
npm registry with a sha512 hash (`scripts/check-lockfile.sh`, so a lockfile change cannot point one at a
tarball elsewhere), and must carry the registry's signature (and its provenance, where it publishes one).
The registry sometimes answers the signature check with something that is not JSON, and npm fails with `FETCH_ERROR` for a run and
not the next; the script tries that again (four attempts), and only that: a wrong signature, or a registry that never answers,
fails (`tests/audit-deps.node.test.ts`).
Those are in `just lint`. Known advisories are not: a new one fails with no change of ours, and would
block every pull request and deploy until fixed. `just advisories` (`scripts/audit-deps.ts`) is a
CI job only when a pull request changes `package-lock.json` (the new versions are then its doing), shown
on the pull request but not in `ci-ok`, so it blocks no merge; and otherwise its own daily workflow (`.github/workflows/advisories.yml`), which holds
nothing up: a production dependency with a high or critical advisory whose fix is over a week old fails
it, and GitHub emails about the run. The dev tools' advisories are listed without failing: they never reach users.

To use a third-party action anyway: ask first, say what it does that a script cannot, pin it, add its
repository to `patterns_allowed` in `infra/github/main.tf`, and `just lint-actions` must pass.

Every workflow starts with `permissions: {}` and each job asks for what it needs (`contents: read`);
checkouts keep no credentials; every job has a timeout. Pull requests run with no secrets.

## SAST (`.github/workflows/codeql.yml`)

CodeQL analyses the app's and the Worker's code on every pull request, on `main` (which a pull
request's findings are compared with) and weekly. It is GitHub's own action, pinned like the others.
What it checks is `.github/codeql/codeql-config.yml`: CodeQL's default (high-precision) suite, and not
the tests, the dev playgrounds or the build scripts. Its findings block a merge at the thresholds of
the `main` ruleset's code scanning rule (`infra/github`): a security finding of high severity or more,
or any other at error level. Below those they are shown, and do not block.

When it is wrong: dismiss a single finding in the repository's Security tab, with the reason (a
dismissed finding no longer blocks); when one query is wrong again and again, turn it off in the
config's `query-filters`, with the reason.

## DAST (`.github/workflows/zap.yml`)

Weekly, ZAP's baseline scan of chordless.app (`scripts/zap-baseline.sh`, `just zap` locally, with
Docker): passive only, so it crawls the site, with a browser too, and inspects what it is sent
(headers, cookies, what pages give away), sending no attacks. Each of its rules is WARN, FAIL or
IGNORE in `.zap/rules.tsv`: a FAIL fails the run (GitHub emails about a failed scheduled run), and the
report is kept as an artifact for a month. When the site passes a rule, make it FAIL, so it keeps
passing. ZAP is pinned by its image's digest; Renovate proposes a new one (below), and its "ZAP is out of date" warning also says when to move.

## Tools

mise installs the tools at the versions in `mise.toml` (node, just, arbitre, zizmor, shellcheck,
terraform, oasdiff). CI installs mise itself from its release, checked against the SHA-256 in
`scripts/ci/install-mise.sh` (`scripts/ci/setup-tools.sh`), and each job installs only the tools it
uses. The end-to-end jobs write a `.dev.vars` of made-up values (`scripts/ci/fake-dev-vars.sh`).

mise fetches those tools (and looks up their versions) from GitHub's API, and an anonymous call is 60 an hour for
the runner's IP address, shared with whoever else is on it. That ran out on 2026-11-20: a Deploy failed at `npm ci` and
the Terraform lint failed, both with `403 API rate limit exceeded` from mise. So each workflow that uses mise sets
`MISE_GITHUB_TOKEN: ${{ github.token }}` in its `env:` (`ci.yml`, `deploy.yml`, `terraform.yml`, `advisories.yml`). The
job's own token authenticates the call and needs no permission to read public releases, so the `permissions:` stay as
they were; the name is mise's own, so nothing else (`gh`, `git`) starts using it. A workflow that calls another (deploy
calls ci) needs it in both. A new workflow that runs mise needs it too.

## Caches

`.github/actions/setup` restores, and `.github/actions/save-cache` saves:

| Cache | Key |
|---|---|
| mise's tools | the OS, the tools, `mise.toml` |
| `node_modules` | the OS, `mise.toml` (Node's version), `package-lock.json` |
| Terraform's providers | the OS, the stacks' `.terraform.lock.hcl` files (jobs that install `terraform`) |
| npm's downloads | the OS, `package-lock.json` (or the newest older one) |
| Playwright's browser | the OS, the browser, `package-lock.json` |
| The npm signature check's stamp | `package-lock.json` (jobs that run `just audit`: Lint) |

`node_modules` can be cached whole because no install script runs (`.npmrc`): it depends on nothing
but the key. On a hit, `npm ci` is skipped.

The providers are a plugin cache directory (`TF_PLUGIN_CACHE_DIR`, `~/.terraform.d/plugin-cache`, set
by `scripts/infra-check.sh`, which also keeps one on a developer's machine): `terraform init` takes a
locked provider from it and goes to the registry only for one it lacks, so a blip of the registry's
network cannot fail the lint of a run that has them. The lockfile's hashes still check what is used.

The stamp is a file, `~/.cache/chordless/npm-signatures-verified`, holding the hash of the `package-lock.json` whose signatures
`npm audit signatures` last found right (`scripts/audit-deps.sh`). The signatures of a published package do not change, so a
lockfile that was verified once is not asked of the registry again: on 11 and 12 Dec 2026 the registry answered `OK`, not JSON,
to the attestations of one package, from GitHub's runners and for longer than the script's retries last (and not from a
laptop), and that failed the Lint of every pull request in that time. A lockfile that changed has another hash, and another
key, and is checked in full, so a new or updated dependency is always verified; the stamp is written only by a check that
passed. The same stamp spares a developer's `just lint` the network once a lockfile has passed (delete the file to check again).

A pull request can read `main`'s caches but not save any, and `main` never reads a pull request's, so
nothing a pull request does can end up in what `main` builds. Caches are saved on `main` only, by one
job per key: unit tests (Linux packages, Chromium), lint (its tools), and the macOS and Windows jobs
(their own). WebKit for Linux, and the 172 Ubuntu packages it needs (94 MB, from mirrors that are at times very slow), have a
workflow for it, `webkit-cache.yml`: every night, and when the lockfile changes on `main`, as a deploy runs no WebKit job. The
packages are for a version of Playwright and an image of the runner; where the cached ones do not suit a runner they are
downloaded as before (`scripts/ci/install-browser.sh`). A browser's key is Playwright's version, not the lockfile's hash, so that
a change to another package does not store the same browser again. A weekly run of CI on `main` keeps them from expiring (GitHub drops a cache unused for a
week). The deploy job uses no cache at all.

## Dependabot (`.github/dependabot.yml`)

One pull request a week (Mondays) of every npm package, action and Terraform provider (each stack in
`infra/`: its versions and `.terraform.lock.hcl`) with a new version, each at least a week old
(`cooldown`); security updates when an alert comes, those at once in one pull request. A merged
provider bump changes `infra/`, so the Terraform workflow plans it and waits for you before any apply; a
plan that fails holds up the next deploy (which plans first) until the bump is reverted. Each
is set to merge itself once its checks pass (`.github/workflows/dependabot-auto-merge.yml`): the same
checks as any pull request.

## Renovate (`.github/renovate.json5`)

Dependabot has no support for mise, or for an image pinned by digest in a script, so
[Renovate](https://docs.renovatebot.com/modules/manager/mise/) keeps those up to date: the tools pinned
in `mise.toml`, and ZAP's image in `scripts/zap-baseline.sh` (a regex manager reads the digest and the tag
in its comment). Only those (`enabledManagers`): npm, actions and Terraform providers stay Dependabot's,
so the two never propose the same change. We are trying Renovate on these two before deciding whether
it should do it all. It is the hosted Mend Renovate
app, installed on this repository by hand (github.com/apps/renovate): the config is the only thing in the
repository, and the app has no secret of ours. It is a third party that can push branches, but a
pull request from it goes through the same checks as any other, and `main` is protected by the ruleset.

The rules are Dependabot's: one pull request a week (Mondays, before 7, London time) of every tool with
a new version at least a week old, merged by itself once its checks pass (GitHub's auto-merge, with a
merge commit). A major version is its own pull request and is not merged by itself: Node 22 to 24 is a
decision. (gcloud numbers every release a major, so it is exempt.) ZAP's is its own pull request, never
merged by itself: a new ZAP can make the weekly scan fail, which no pull request's checks show.

Not covered: mise itself, which CI installs from `scripts/ci/install-mise.sh`, pinned with a SHA-256 for
each platform; a new version needs new hashes.

## Terraform (`.github/workflows/terraform.yml`)

Every push to `main` plans every stack and, if anything differs, applies it once you approve, as the
first part of the deploy (`deploy.yml`, below; both workflows use the same steps, `scripts/terraform-ci.sh`).
`terraform.yml` is the nightly drift check and a manual run. In each:

1. **Plan**, in the `infra` environment, with credentials that can only read (an R2 key that reads
   the state, so the plan takes no lock; a GitHub token that reads the repository's settings). The plan
   is in the run's summary. A plan that only has the provider reporting values of its own (the D1
   database's `file_size`, `num_tables` and `version`, which provider 5.29 plans as "known after apply" on every
   run) is **not a change**: `scripts/plan-noise.jq` says so, only when every change is an update in place and
   every value Terraform knows is as recorded (a create, delete, replace, import, move or changed output is
   always a change), so that a deploy does not wait for an approval to change nothing, nor the nightly check
   fail every night. `ignore_changes` cannot do this: Terraform refuses it on values the provider decides. It is a workaround for the provider's bug (no upstream issue has been filed), to be removed when a release fixes it; the comment in the script says when.
2. **Apply**, in the `infra-apply` environment, which waits for your approval: read the plan, then
   approve, and exactly that plan is applied, with credentials that can write.

Nightly, every stack is planned, and the run fails if any would change: something was changed outside
the code (a console, a dashboard). Put it in the code, or undo it.

Pull requests run none of it: they have no secrets. The `github`, `cloudflare` and two Google stacks are in CI; `google-ci`, which says what CI may do to
Google, is planned and applied by hand (`infra/README.md`). Google is signed in to with no stored key: Workload Identity
Federation, `scripts/ci/google-auth.sh`. Each run
also checks its credentials' expiry (`scripts/ci/check-expiry.sh`): a warning 30 days before, a failure
7 days before, so the nightly run says so in time. The credentials, and rotating them:
`infra/README.md`.

## Deploys (`.github/workflows/deploy.yml`)

One run, in order, so a deploy never runs before what it depends on:

1. **CI** (`ci.yml`) on the commit.
2. **Infrastructure** (the plan and apply jobs of `terraform.yml`, repeated in `deploy.yml` with the same
   steps, in `.github/actions/terraform-plan` and `-apply`): every stack CI looks after is planned, and applied after
   the owner approves if anything differs. A rejected or failed apply stops the deploy; nothing
   differing is a pass. (Every stack, not those a push changed: a run that a newer one superseded
   would lose its change otherwise.) Additive infrastructure goes first, which is the order a deploy
   needs. To remove something, deploy the code that stops using it, then remove it in a second pull request.
3. **Build**, in a job with no secrets: `vite build`, and `scripts/build-hash.ts`, a hash of the build
   before the release number is added, written to `/version.json`. Its `client` field holds the [release metadata](BETA_CHANNEL.md#one-contract-per-build).
   Both IDs are reproducible across checkouts. The smoke test checks the client build ID
   format and local IndexedDB schema range and requires `/api/compatibility` to confirm
   support for its API major. The usual retry window allows the Worker and the assets to
   reach the same location at different times.
4. **Deploy**, in the `production` environment (main only), the one job with the Cloudflare token. It
   skips itself when the commit is not the newest on `main`, or when the live `/version.json` already
   has this build's hash (`force` overrides); the live site is asked, not a record kept, so a failed or
   rolled back deploy is tried again. Otherwise, `just verify-build` recomputes the downloaded build's
   hash and checks it against the build job's output. It also checks the unstamped
   `version.json`, excluded from its own hash. The upload includes the generated
   `client/.assetsignore` and fails on any other hidden path. Only then are the Worker's secrets checked
   (`check-prod-secrets.ts`), the [client release](#client-release-records) is assigned, `wrangler deploy` runs from the labelled artifact (its message, in Cloudflare's list of versions, is the release, the build's hash and the commit), `scripts/ci/smoke.sh` waits
   for the site to run that hash and answer (the same script runs in every pull request's checks, on a local preview of the build: `just smoke`, so a deploy does not find first that it asks for a route that is gone; the migrations of the register of teams' D1 database,
   `migrations/`, are applied between the two, after a restore point for the database is noted in the job's
   summary (D1 Time Travel: `docs/MIGRATIONS.md`, "Backing up first"); they only add, so the previous Worker still runs on
   them), and on failure `wrangler rollback` puts the previous version
   back (Durable Object and D1 migrations only add, so they stay; `TeamSpace`'s deletion, v3, was the one exception, with nothing in it).
   (That is for a build that fails its smoke test, which no device has updated to. Once devices have, a rollback would
   leave them unable to open a database a newer build upgraded: a bad release is fixed by a new one, `docs/MIGRATIONS.md`.)

The jobs are repeated, not called: a called workflow did not get the secrets of an
environment its caller's job would need (the first run showed `GH_TERRAFORM_TOKEN` empty in a called
workflow): the environment is on the job, and the secrets go into the shared steps as inputs. The
apply jobs share the `terraform` concurrency group, so two never run at once.

**When it runs.** On every push to `main`; every morning but Sunday (Monday to Saturday, 07:30 UTC), to
deploy what a push did not (a merge made with a workflow's token, as Dependabot's auto-merge is, starts no
workflow; not Saturday night or Sunday, when the app is used most); and by hand. The scheduled run does not plan the
infrastructure: the nightly drift check (`terraform.yml`) does. A manual run can also skip it
(`skip_infra`): to ship a fix while a plan is failing (a provider bump that no longer plans holds up
every other deploy, which plans first). Whatever the infrastructure needs is then not applied, so
the change it was held for waits for the next run.

Each deploy is listed against the `production` environment, with the live address, in the repository's
Deployments.

Concurrency is per job, not per run: the checks and the build have no effect, so a run's start never waits for the
run before it. A `newest` job first skips a run that main has moved on from (`scripts/ci/is-newest.sh`: a newer commit
that changes more than `docs/` and `TODO`, which start no run of their own, so main moving on by notes alone does not
skip it). The plan and the apply share the `terraform` group, and the deploy has the `deploy` group; none is cancelled,
because an apply, or a deploy between `wrangler deploy` and its smoke test, must not be cut short (a cancel there skips
the rollback). A job waiting for a group is replaced by a newer one. The smoke test asks the page and the API again for up
to two minutes, as it does the files: a location can serve the new assets while it still runs the old Worker.
The list of the files is made from the page and the service worker **each time it asks**, and past any cache (a query and `Cache-Control: no-cache`, as for
`version.json`): a location can serve the build before's copy of the page for a moment after a deploy, which names that build's files, and
every one of them is a 404 in the new version. Made once, from such a copy, the list failed three deploys of four on 2026-12-17 (the
fourth was Cloudflare's API refusing the Worker's D1 binding, code 10021, "try again later"), each rolled back with the build good
(`tests/smoke.node.test.ts` runs the script against a server that does that).

**Cloudflare's own errors are run again.** The deploy, the note of a restore point, the migrations and the rollback go through
`scripts/ci/retry-transient.sh`, which runs a command again (up to 3 times, 30 s and then 60 s apart; 5 for the rollback, as a build that
failed its smoke test is live until it works) when what it printed says the failure goes away with time (Cloudflare's "try again later",
a 5xx, a dropped connection), and not for one that would be the same again (a config, a secret, a failing test), which fails at once with its
own exit status. On 2026-12-17 a deploy failed with "binding DB of type d1 failed to generate. Please try again later [code: 10021]", the
build good (`tests/retry-transient.node.test.ts`). Each is safe to run twice: the deploy makes a version, the restore point is only a time,
and the migrations apply only what is not applied.

The deploy is also the only place `main`'s own checks run after a
merge (`ci.yml` has no push trigger): a pull request need not be up to date with `main`, and this is what
catches two that were each fine and are not together. A merge of only `docs/` and `TODO` starts no
run (`paths-ignore` includes the generated API spec, which the pull request already checked); one that changes anything else runs the
checks and the plan, and deploys nothing if nothing shipped changed. `terraform.yml` has the nightly drift check and a manual run;
a change to `infra/` is planned and applied here, before the deploy. `just deploy` from a laptop still
checks for drift first.

The `production` environment holds `CLOUDFLARE_API_TOKEN` (secret, Workers Scripts Edit on this
account) and `CLOUDFLARE_ACCOUNT_ID` (variable) for deploys, plus `HONEYCOMB_INGEST_KEY` for the
Lighthouse trace export job only. The export job uses `deployment: false` so reading its secret
does not record another deployment. The deploy job has no access to the Worker's secret bindings.

## Next

Nothing planned here that is not in `infra/TODO` (a deploy freeze, the Honeycomb stack in CI).

## Client release records

The production deploy job runs one at a time and checks out the full tag history.
Like the GitHub lint job and local `just ci`, it runs [`just released-api`](API.md#checking-changes-against-older-clients).
It checks API support for protected clients and the [local IndexedDB database
upgrade range](MIGRATIONS.md#changing-a-stored-format-and-its-api) for all published clients.
Checking again under the deployment lock covers releases that landed while CI ran.
A failure stops the job before reserving a new client version or deploying the Worker.
For a local run, refresh release tags with `git fetch origin --tags`.
Local `just ci` and the GitHub lint job also run `just released-sync` against each
protected release. This executes historical client code in the test job only.
The deployment job repeats the contract and version checks without running old clients.

It needs `contents: write` to create annotated tags with the workflow token.
`scripts/client-release.ts` looks up the client build ID in the `client/YYYY.MM.DD.N`
tags. Each annotation records the client manifest, first commit and UTC reservation
time as JSON. A new ID gets the next number for the UTC day, starting at 1. A failed
reservation stops deployment. Never move, delete or recycle these tags.

The build and client hashes identify the reproducible payload before labelling.
The deploy adds the label to `index.html` and `version.json`. Smoke verifies that both
agree on the expected version and client ID. `just smoke` and the built browser tests
use a temporary preview number without writing tags. Unlabelled development builds
use the service worker version when available.

After smoke succeeds the workflow adds `published/YYYY.MM.DD.N` once. Its annotation
holds the release notes with that version as the heading. The workflow collects
files added since the last successful publication, so a failed rollout does not
consume a note.
A release reservation on its own does not establish successful publication. If writing
the publication tag fails after smoke, the site stays up. Rerun Deploy with `force`
on the same build to finish recording it.

### Staging client bundles

The optional staging step runs after reservation and before Wrangler deployment.
Wrangler still serves the site. Staging neither publishes a release nor moves a channel.
The two [planned channels](BETA_CHANNEL.md) continue to share one live client.

1. Approve the Terraform apply for the private `chordless-releases` R2 bucket.
2. Create an R2 Object Read & Write token scoped only to that bucket. Put its S3 key ID
   and secret in the GitHub `production` environment as `RELEASES_ACCESS_KEY_ID` and
   `RELEASES_SECRET_ACCESS_KEY`. Keep the song library and Terraform credentials separate.
3. Set the `production` variable `STAGE_CLIENT_BUNDLES` to `true`. The next deployment
   runs `just stage-client-bundle`. To stage the current build immediately, run Deploy
   with `force` on main. This also redeploys the Worker. Remove the variable to stop staging.

`just smoke` runs `just check-client-bundle` locally without credentials. It inventories the
stamped shell, service worker and all client files, including lazy imports. The inventory
omits Wrangler control files and `version.json`, whose deployment hash changes on a
Worker-only deploy. The client release record stays in the inventory.

The uploader requires a matching reservation tag. It creates objects under
`releases/<build-id>/` using [conditional writes](https://developers.cloudflare.com/r2/api/s3/api/)
and reads each back byte for byte. It writes and verifies `bundle.json` last. That file
lists paths, byte lengths and SHA-256 digests. Ignore any prefix without a verified
inventory. A failed upload stops deployment. Retry the same build to finish an interrupted
upload. If an existing object differs, investigate the mismatch before retrying.
No automatic cleanup runs during staging.

### Writing release notes

Ordinary merges need no release note. Use a descriptive PR title so the change is
easy to identify when drafting the Stable summary. To suggest wording for a change,
optionally add a file with a unique name under `release-notes/`, for example
`release-notes/about-version.md`. Start with
`## New`, `## Improved` or `## Fixed`, then write one short paragraph about what
the person can now do. Lines can wrap.

Commit the file and run `just release-notes` to preview the grouped notes. The
preview reads Git commits, so it excludes uncommitted files. It compares the last
published tree with HEAD and only includes added Markdown files. When reverting
an unpublished change, remove its note too. Editing a published file does not
announce it again. Empty sections are omitted.

Local CI, the GitHub lint job and the serialized deployment check the notes. A
malformed new entry stops deployment before version reservation. The publication
tag is still written only after smoke succeeds. Worker-only deployments that reuse
a published client leave pending notes for the next new client.

### Drafting Stable notes

Refresh the tags with `git fetch origin --tags`. Run `just stable-draft PREVIOUS CANDIDATE`
with the last promoted Stable CalVer and the published candidate. While there is
one channel, try any two published versions, for example
`just stable-draft 2026.12.23.1 2026.12.23.13`. Both endpoints are explicit so a
skipped promotion, an intervening Beta or a newer checkout cannot shift the range.

The command prints Markdown and makes no changes. It groups optional entries still
present in the candidate and lists the first-parent commit titles for review. Main
uses merge commits, so each PR appears once with its number. Review the list for
changes without entries, combine related work, and omit internal or reverted changes.
Remove the checklist before publishing the summary. The command does not promote a build or
publish the reviewed summary.
