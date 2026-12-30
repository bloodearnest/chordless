# Testing

`just format lint test` checks everything: formatting, linting, then three test suites.
Run it before committing.

`just test` runs the suites at once (`scripts/test-all.sh`): the node and browser unit tests in
the background while the Help pictures are taken and then the Playwright tests run, with the
Playwright servers started at the beginning. Each suite uses a worker (or a page) for every two
processors the machine allows (`os.availableParallelism()`: a core each on this machine, and a CI
runner's share), so what runs beside it has room. A background suite's output is printed when it
is done, all of it if it failed, and kept in `.stats/<suite>.log`. Because the suites share the
machine, a test that waits a fixed time, or leans on mocha's 2s timeout, will fail now and then:
wait for the condition instead (`waitUntil`, `expect.poll`), and give a test that does a lot a timeout
to match.

| Suite | Runs | Files | Recipe |
| --- | --- | --- | --- |
| Node | `node --test` | `tests/*.node.test.ts` | `just test-node` |
| Browser unit | Web Test Runner, in Chromium | `tests/*.test.ts` (not `*.node.test.ts`) | `just test-unit` |
| End to end | Playwright, against `just serve` | `tests/*.playwright.ts` | `just test-browser-headless` |

Flaky tests, and what has fixed them so far (December 2026), since the same causes come back:
- **A fixed wait for work that takes as long as the machine is busy** (`setTimeout(60)` after a save). The page says when it is
  done (`SpacePeople.whenIdle()`), and the test waits for that; a test where the work is made slow on purpose fails with the
  old wait.
- **A press measured before the layout stops moving** (a resized window, text fitted to the screen). Wait until the element's
  box is the same twice, measure then, and make the gesture again if it opens nothing (`hold` in `chart-annotations`).
- **Asserting what depends on the machine** (how many songs were drawn at first: the window tuner steps in when frames run long).
  Assert what must hold for every machine.
- **The library's one second for `waitUntil`**, which a page that saves to IndexedDB, fetches and then draws outlasts on a busy
  machine: `waitUntil` is `tests/test-helpers.ts`'s, which gives it eight (a wait for a condition costs only the time it takes).
- **A limit for slow work**: Verovio engraving, a page's first load, the background fetch of the heavy files. A named, larger
  limit for that work (`ENGRAVE_MS`), not a larger one for everything.
A way to find them: run the suite again and again with more workers than cores (`just test-e2e chromium --repeat-each 3 --workers 20`),
on a machine nothing else is using: a machine already busy kills the web server, and every test after it fails.

New test files are picked up by their name; there's no list to add them to.

`just test` ends with `just stats`, which records each suite's test count, failures, run time and
coverage (lines, branches, functions; the end-to-end suite has none, and the node suite's is of
`worker/src` only, with the files it cannot see, such as `worker/src/index.ts` which runs under
wrangler, listed as `notMeasured`) with the commit, as a
line in `docs/stats.jsonl`: one line per commit, the latest run on it. The suites leave what it
reads in `.stats/` and `coverage/` when they run in full, so a run of some files does not
record anything.

### The log of what the tests catch

When a test fails, and the cause is known, add a line for it:

```bash
just test-catch '{"suite": "node|unit|e2e", "test": "file › name", "kind": "regression|existing-bug|test-bug|flaky", "summary": "one sentence", "caught_by": "new-test|existing-test"}'
```

- It is one file, `test-catches.jsonl` in the git directory that every worktree of a clone shares (`just test-catch` says where), so
  it outlives the worktree. It is not committed. (Until 2026-12-30 each worktree had its own in `docs/`, which went with it.)
- `regression` is a bug in code being changed at the time, work in progress too; `existing-bug` was already there. `test-bug` and
  `flaky` are failures where the test was at fault, to see which tests cost more than they catch.
- `caught_by`, for the two kinds of bug only, is `existing-test` when a test that was already there failed, and `new-test` when one
  written with the change found it.
- `fix` is the branch you are on unless you give it (`"#42"`), and `date` is today.
- Not logged: a test written first that fails as expected, or code broken on purpose to check a test.

The Help pages show pictures of the real controls (`public/help/`, light and dark). `just test`
retakes them first, with `tests/help-images.shots.ts` (`just help-images` alone does the same), so
they follow how the controls look: commit what changes. It is not one of the Playwright tests (it
writes files); `tests/help-images.node.test.ts` checks every picture the help names exists, and
`tests/help.playwright.ts` that the help shows the one for the theme.

Tests are TypeScript, type-checked by `tsc -b` (part of `just lint`) with `strict` on, except
`noImplicitAny` (`tsconfig.tests.json`, `tsconfig.node.json`): helper parameters and `let`s need no
annotations, but everything the tests call is checked against the app's types, including null
safety. To keep it that way:

- Build records with `tests/builders.ts` (`makeSetlist({ date })`, `makeSong`, `makeEntry`,
  `makePadSet`, `makeChart`, `makeLocalState`, `makeAnnotation`) rather than partial literals cast with `as any`.
  A test that needs a record the app would never hold says so with `as unknown as T`.
- Build lead sheets with `tests/score-build.ts`: `measure(1, ['C4:1:Ho-', 'r:1'])` for the short form,
  and `note('B', 4, { alter: -1 })`, `rest()` and `bar(events, { fifths: 1 })` for what it cannot
  say, giving only the fields the test is about. `tests/score-sample.ts` is a lead sheet and its record,
  ready made.
- `must(await db.getSong(id)).title` (`tests/must.ts`) asserts a value is there and narrows it.
  Chai's `expect(x).to.exist` does not narrow. Not inside `page.evaluate`: that code runs in
  the page, where the helper does not exist.
- Declare fakes with `implements` of the narrow interface the code under test takes
  (`ClickAudioContext`, `SongSelectPage`, `Pick<Storage, ...>`), and type empty arrays
  (`const log: string[] = []`: with `noImplicitAny` off, `[]` is `never[]`).
- Type table-driven cases (`const cases: [string, Route][] = [...]`) and use
  `as const satisfies Route` for route literals.
- Playwright's `page.evaluate` callbacks run in the page: import app modules there by their URL
  (`await import('/js/db.ts')`), and declare the globals the tests put on `window` in
  `tests/page-globals.d.ts`.

## Node tests

For code that doesn't run in a page:

- **D1 in a test is `tests/d1-db.ts`: a SQLite with D1's limits.** `d1Db()` (and `d1Sqlite()` for a test that applies
  migrations itself) opens `node:sqlite` with Cloudflare's limits set (a LIKE or GLOB pattern of 50 bytes, 100 bound
  parameters, 100 columns, 5 terms in a compound SELECT, 100 KB a statement, 2 MB a value: `D1_LIMITS`, from
  https://developers.cloudflare.com/d1/platform/limits/). SQLite allows far more, so SQL that D1 refuses used to pass every
  test and fail in production (migration 0034's long GLOB made each library song write a 500). A limit is checked when
  a statement runs, so it is a test that writes to a table that finds a bad pattern in its check. Never open a bare
  `new DatabaseSync(':memory:')` to stand in for D1. It needs the Node of `mise.toml` (one that has the `limits` option;
  an older one ignores it, so `d1Sqlite()` throws). `just` runs every recipe under mise's tools (`scripts/just-shell.sh`), so
  `just test-node` has it whatever Node the shell has; calling `node --test` yourself may not.
- `worker.node.test.ts`: the whole Cloudflare worker in workerd, as `wrangler.toml` deploys it, through
  Wrangler's `createTestHarness()` (made-up secrets: no `.dev.vars` needed): static files, the SPA
  fallback, that the routes are wired up, the dev pages, and the email handler
  (`worker.getWorker().email(...)` needs a `Message-ID`). Slow, so it checks the wiring, and the
  logic is tested in Node on its own:
- `worker-router.node.test.ts`, `worker-session.node.test.ts`: the Worker's routing
  (`worker/src/router.ts`: what is the API, what is refused as cross-origin, share links, dev pages,
  the 500) and the sign-in routes (`session.ts`), with the assets, cache
  and Google replaced. `index.ts` is only what needs `cloudflare:email` and the Workers cache.
- `google-auth.node.test.ts`: checking a Google ID token (signature, issuer, audience, expiry).
- `shares.node.test.ts`, `share-page.node.test.ts`, `share-notify.node.test.ts`: share
  links: who may make, read and stop one, the preview of the page a link opens, and telling its readers of a change.
- `import-plan.node.test.ts`: matching an email's songs to the library.
- `manifest.node.test.ts`: the web app manifest's install-only features (shortcuts, file handler, share target) point at pages that exist.
- `samples.node.test.ts`: the sample charts in `public/samples` are real charts, credited properly, with no CCLI number.
- `songselect-link.node.test.ts`: the SongSelect search link for a missing song.
- `download-emails.node.test.ts`: the Gmail downloader (`scripts/`), against a fake Gmail.
- `email-setlist.node.test.ts`: reading a forwarded email as a setlist, on made-up emails.
- `emails-private.node.test.ts`: the importer over the real emails in `tests/fixtures/private/emails/` (skips when there are none): checks that every one reads as a well formed setlist.
- `import-setlist-update.node.test.ts`: what an email changes in a setlist that has its date already (added, removed, keys, order).
- `check-import.node.test.ts`: a setlist read from an email, cut down to what the page can trust.
- `email-worker.node.test.ts`: the email Worker's handler (`worker/src/email.ts`), with a fake message: the reply goes to the sender, with a link; no songs, too big, and header injection.
- `email-mime.node.test.ts`: reading a raw .eml (attachments, a message forwarded as an attachment, HTML only).
- `events.node.test.ts`: every component event class has a unique, namespaced
  `type` (`component:event`), so two events can't collide.

## Browser unit tests

Mocha (`describe`/`it`, from `window`) with `expect` from `@open-wc/testing`, run in real
Chromium by Web Test Runner (`web-test-runner.config.js`). The code under test is the
app's own modules, imported directly: there's no build step to test around.

- **Components** render with `fixture(html\`<import-queue></import-queue>\`)` and are
  driven through their shadow DOM and events. Component tests also check accessibility
  with axe: `await expect(el).to.be.accessible(A11Y)` (`A11Y` is in `test-helpers.ts`).
  The colour checks only see the light theme.
- **Database** tests use the real IndexedDB in the test browser. Tests share it, so
  give records unique names or ids (see `unique()` in `song-utils.test.ts`). Migrations
  are tested by building a database at the old version by hand, then opening it with
  `ChordlessDB` (see `db.test.ts`).
- **Sync** with Chordless is tested in pieces: the outbox and the sync of a space (`space-data-*.test.ts`), what the Worker
  answers (`*.node.test.ts`, which run the real Worker in workerd), and the whole in the browser (`*.playwright.ts`).
  `device-harness.ts` gives simulated devices (`useDevices()`: `makeDevice`, each with its own database, and `addSetlist`,
  `addSong`). Pad sets run against a `MemoryStorage` (`memory-storage.ts`), which counts the calls and fails the ones a test names.
- **Routing** has pure functions (`router.test.ts`: URL to route and back, and how a move
  changes the history), and the runtime, tested with the real History API, shadow DOM and
  clicks (`app-router.test.ts`). Views are tested like components; `home-view.test.ts`
  also checks there is a view for every route.
- **The open setlist and its room**: the state (`live.test.ts`: in memory, its events), the header's dot with what the setlist page does with it (`setlist-page-edges.test.ts`), and when the channels are let go (`live-sync.test.ts`).
- **Transposition** (`transpose.test.ts`) generates one test per case from a table, so a
  failure names the chord and key.
- Shared setup is in `test-helpers.ts`: `deleteDatabase`, `uniqueName`, `TEST_SPACE`,
  `suppressConsoleLogs`, the waits below, and `installFakeTimers()` (a clock that moves only on
  `await clock.tick(ms)`, for code that fades or waits: see `pad-audio-controller.test.ts`;
  `{ date: true }` moves `Date.now()` with it, for code that measures how long passed, as a long
  press and the wake lock's idle limit do).
- **Waiting.** Wait for what the test is about: `waitUntil` from `@open-wc/testing` (it takes an
  async predicate too, for a database read), or a promise the code gives (a Lit `Task`'s
  `taskComplete`, a load that can be run again and awaited). A fixed time is only for what it
  names: `nothingFor(ms)`, time for what must not happen to have happened if it were going to
  (and only that: a wait before something that must happen is a `waitUntil`); `nextTimestamp()`,
  so what is saved next has a later time; `settle()`, to let what is queued run; and `wait(ms)` for
  a fake's own delay. When the point is that something happens once, wait for it, then give a
  second one `nothingFor` to come. Don't poll with a function that uses up what it reads (songs
  taken with `takeIncoming`), and don't let a loop run out quietly: `waitUntil` fails at its timeout.
- `suppressConsoleLogs()` (`test-helpers.ts`) hides the app's logging, printing it
  only for tests that fail.

Run one file with `just test-unit tests/db.test.ts`. It serves on a port that is free, so runs in
two worktrees do not meet, nor do their smoke tests (`just smoke`). `CHORDLESS_WTR_PORT=<port> just test-unit` serves on one that is known.

A full run starts the slowest files first, by the times of the last full run
(`.stats/unit-files.json`, written by `scripts/wtr-stats-reporter.js`): one page holds one file,
so a slow file that started last would hold up the end of the run on its own. A file that takes
much longer than the rest is better split (as the random histories are, a file to a mode), and a
component's own pauses (a message shown for two seconds) shortened in its tests, as
`SetlistShare.copiedMs` is.

## End-to-end tests

Playwright drives the app as a user would, served by a dev server of their own, with the service worker and real page loads.
Tests run fully in parallel, each in its own browser context.

**The ports are chosen at random for each run** (`playwright.ports.ts`, which asks `scripts/free-port.ts` for them and puts
them in `CHORDLESS_E2E_PORT` and `CHORDLESS_E2E_BUILT_PORT`, so that the workers and the servers find the same ones), so that a
run never meets `just serve` on 8787, `just preview` on 8788, or another run's servers: with fixed ports (8791 and 8792) two runs
on one machine (two worktrees, or an agent's session and a person's) shared a server, and the second tested the first's code,
and passed or failed on it, with nothing to say so. A server already on a port is used only where `just test` started it
(`scripts/test-all.sh`, which chooses its ports the same way and says so in the same variables). Name the ports to look at a
run's server: `CHORDLESS_E2E_PORT=5000 just test-e2e chromium …`. The servers' dependency cache is the same for every run
(`node_modules/.vite-e2e`), so a run does not start cold; one run at a time in a worktree.

| File | Covers |
| --- | --- |
| `media-player.playwright.ts` | The media player's place in the corner of the page: its tab of keys, and the deck that slides up behind them, on phones, a tablet and a desktop |
| `views.playwright.ts` | Moving between views in place: history, titles, the menu, leaving a setlist or the library cleanly, the media player carrying on |
| `live-mode.playwright.ts` | A setlist has no live button, holds the screen while open, and lets go on leaving |
| `live.playwright.ts` | A setlist in use: moving between songs, scrolling, sections, reordering, deleting, keys |
| `app.playwright.ts` | Themes, loading, display preferences, the menu, modals, the storage page |
| `songs.playwright.ts` | The library, song and setlist info, importing, the bookmarklet page |
| `song-versions.playwright.ts` | A song with several versions: one card, and choosing the version to open or add |
| `song-settings.playwright.ts` | A song's settings in a setlist, the media player's settings |
| `service-worker.playwright.ts` | The service worker serving the shell, and reloading offline |
| `dev-pages.playwright.ts` | Every page in `src/dev/` loads without errors |
| `about.playwright.ts`, `device.playwright.ts`, `app-update.playwright.ts` | The About page, the This device page, and the update notice in the menu |
| `first-use.playwright.ts`, `welcome.playwright.ts` | The first-use setup modal, and the welcome card |
| `import-setlist.playwright.ts` | Importing a setlist from an email's link |
| `share.playwright.ts`, `share-button.playwright.ts`, `share-and-open.playwright.ts` | Opening a share link; the share button; songs shared to the app or opened with it |
| `read-only.playwright.ts`, `setlist-title.playwright.ts` | A read-only space (edits still work); a setlist's title in the header |
| `wake-lock.playwright.ts` | Keeping the screen awake |
| `built.playwright.ts` | The production build (the `built` project, on its own port): the precache, offline, security headers, CSP |

Two projects: `chromium` (everything else, against the dev server) and `built` (only
`built.playwright.ts`, against `vite build` and `vite preview`). A run that names test files,
none of them `built`, skips the build. A failure keeps its trace: in a whole run, only the steps,
console and network (the page's DOM at each step costs a fifth of the run), and with the DOM in a
run that names files, so run a failing file again to look into it.

**`@logic`.** On a pull request, CI's WebKit and Windows (Edge) jobs skip the tests tagged `@logic`
(`test('...', { tag: '@logic' }, async ...)`, or on a `test.describe`), about half, to save their time;
Chromium on Linux runs them all, and so do the daily macOS run and the weekly one. Tag a test `@logic` when it would behave the same in any
browser on any platform: app logic, what is saved, what a dialog says, a request's answer. Leave it untagged
when it leans on the browser or the platform: layout and themes, scrolling and touch, drag, the service
worker and offline, the keyboard and focus, files and sharing, audio, the screen wake lock, storage. A
new test is untagged, so it runs everywhere until someone judges it. See what a platform runs with
`npx playwright test --list --grep-invert @logic`.

**A click just after a dialog closes, in the setlist.** `locator.click()` has the browser scroll its target into view
first, even one that is in view. In WebKit on a Mac, within a few hundred milliseconds of a dialog closing, that can move the
setlist's row of songs to the next one, which the page takes for a swipe (it leaves edit mode). A person's click does not
do it. Press with `page.mouse.click()` at the button's place there, as "deleting a song asks first" does
(`tests/live.playwright.ts`).

Import `test` and `expect` from `tests/fixtures.ts`, not `@playwright/test`. Its `test`
fails any test whose page throws an uncaught error, starts with the first-use modal answered
(`test.use({ firstUse: true })` opts out), and pins the date to 14 October 2026 (the clock still
runs), so the year-less dates in the seeded setlists ("Sun, 11 Oct") don't change when the
year does. It also has:

- `openApp(page, path)` waits for an active service worker to control the page, any first-install
  reload to finish, and the router to show the first view (`window.chordlessBooted`). Use this before
  writing fixtures, submitting a share or starting another navigation. Tests of worker installation or
  the initial cache can use `waitForServiceWorker(page)` without waiting for the view.
- `seedSong(page, { setlistId })` and `seedSetlist(page)`: put a song, or a setlist of
  three songs (`SETLIST_SONGS`), in the app's database, the way the app stores them.
- `fromDB(page, method, ...args)`: calls a `ChordlessDB` method in the page, to check
  what was saved.
- `enterEditMode(page)`: turns on edit mode, clicking again if the first click came
  before the app was listening.

To check that a move happened without loading a page, mark the document first
(`window.sameDocument = true`) and see that the mark survives: `views.playwright.ts`
has `markDocument` and `isSameDocument`. A test that needs to hold back a request with
`page.route()` should turn the service worker off (`test.use({ serviceWorkers: 'block' })`):
its first install reloads the page, and Playwright's routes don't see requests the service
worker makes.

Find elements by role and label (`getByRole('button', { name: 'Remove' })`,
`getByLabel('Date')`), scoped by component (`page.locator('#app-header')`). CSS classes
are only for things with no role yet, such as the key and capo pickers' options.

The app does a lot asynchronously, so wait for what a user would see, or for what was
stored (`expect.poll(() => fromDB(...))`), before the next step. In particular, don't
reload until a change has been saved. Running tests in parallel makes the machine
slower, which shows up races like these: `just test-browser-headless --repeat-each=5` is a
good check for a new test.

`just test-browser-ui` opens Playwright's UI, to step through a test.

`just test-webkit [files]` runs the same tests in WebKit (the `webkit` project, Desktop Safari), which is
what every iPhone and iPad browser uses. It is opt-in, not part of `just test`: it roughly doubles
the run. Use it for layout and modal problems reported on Apple devices. `just install-webkit` fetches
it once (on Linux it also needs system libraries: `sudo npx playwright install-deps webkit`).

## How much of the machine a run takes

A runner has at most four tests going at once, or one for every two processors on a smaller machine
(`scripts/test-workers.ts`; decided 2026-12-23). A developer's computer often has the runs of several sessions on it, and at
half of 24 processors each, two of them overloaded it: tests that were right timed out. `just ci` runs one suite after another.
`just test` has two runners going, the node and then the browser unit tests beside the Playwright ones, so each has half.
`CHORDLESS_WORKERS` sets another number, for any of them; CI sets its own for the end-to-end jobs (`docs/CI.md`).

## Property tests

Use `CHORDLESS_WORKERS=3 just ci` to run them with three workers (above, "How much of the machine a run takes").

To replay a weekly run, use the command in the job summary, for example
`CHORDLESS_WORKERS=3 just test-fuzz 12345`. This runs the Node files using
`CHORDLESS_FUZZ_SEED` or `CHORDLESS_SEARCH_SEED`, then the browser models in
`tests/*-model.test.ts`. The ordinary suites keep their fixed seeds and run counts.
Keep a small regression example for each new failure after shrinking it.

What the approach found in this app, what it cost, and how to write one: `docs/PROPERTY_TESTS.md`.

For code with rules that hold for every input (transposing, merging, parsing), a test states the
rule and `fast-check` tries it on generated inputs, instead of a person choosing a few examples. The
aim is for these to replace example-based unit tests where they cover the same ground: a hand-written
example stays only when it pins a decision (a note name that is a choice, not a law) or a bug that
the generators could not reach.

- Run in Node, as `tests/<topic>.node.test.ts`, with `numRuns` and `seed` from
  `CHORDLESS_FUZZ_RUNS` and `CHORDLESS_FUZZ_SEED`: seeded by default, so `just test` is the same every
  run, and a long run with a new seed (`CHORDLESS_FUZZ_RUNS=30000 CHORDLESS_FUZZ_SEED=$RANDOM`)
  looks further. A failure prints the smallest input and the seed and path that replay it.
- State what is true of every input (a round trip, a shift by n moves every note by n, nothing
  throws), not what the code does. Where the code and the rule disagree, either the code is wrong
  or the rule is: `{ todo: '...' }` keeps a disagreement that is for the owner to decide in view
  (it runs, reports, and does not fail the suite) until it is settled.
- A bug a generator finds is kept as an example test as well, and logged (`just test-catch`).
- A property that cannot fail is no property: break the code on purpose once and see it fail.
- `tests/space-data-merge.node.test.ts` checks the three-way merge of a space record
  (`mergeSpaceRecord`, which lays this device's edits over the server's) with generated edits: an edit
  nobody else made is kept; edits to different fields or entries all land, whichever device merges;
  an edit to the same thing on both sides is a conflict and this device wins; no entry is lost or
  doubled; order is kept. Mutation-tested with Stryker (a spike, not in the repo): 98% of the merge's
  mutants killed by these properties alone, from 82% for the first version, which missed the conflict
  cases and field removal until a survivor list said so.
- `tests/church-teams-model.test.ts` (a browser test) is the same for a church's teams: one IndexedDB database per
  device holds the library, each team has its own handle, store and server stream, and after random edits,
  syncs, faults, restarts and a team taken off a device every team must equal its server, with no setlist of
  one team on another's server or held under another's name.
- `tests/space-data-model.test.ts` (a browser test: the store runs on IndexedDB) runs three devices and an
  in-memory server that follows the Worker's rules through random edits, syncs, lost requests and
  going offline, then settles them. Every device must end holding what the server holds, with no
  entry doubled; when the devices edited different things no edit may be lost, and when they edited the
  same things every value must be one that was written. `?runs=` and `?seed=` on the test page look
  further. The server is `tests/space-server-fake.ts`, which is not trusted on its own:
  `tests/space-server-contract.node.test.ts` sends the same random changes to it and to the Worker's own
  handlers (a person's setlists and a church team's, over the real migrations on SQLite) and requires
  every answer, and what each then holds, to be the same. Break the fake's version rules on purpose
  and that test fails. The fake does not validate (the Worker's records are valid by construction,
  which the contract test checks with the Worker's `parseSetlist`), and a team's server keeps no leader
  name, so a name is not sent to it. It found a bug (fixed, see
  docs/SYNC_ARCHITECTURE.md): a write the server applied but whose answer was lost was unknown to the
  device, so an edit made after it that undoes it was lost. It was found in three steps: by the
  random runs; by a small world (one setlist, two fields) where a pattern of a few steps comes up
  often, after a bigger world with many fields missed the two-device form of it in 2000 runs; and
  only once the fields could be set back to their starting values, which the first generator never did.
  A property that never produces the case cannot find it. A second property adds setlists made and
  deleted: it found a setlist deleted on one device and edited on another leaving the devices apart for
  good (the edit was refused and kept), now settled by "an edit beats a delete". Three devices, a setlist
  made on two devices at once with different names and songs, and a failing read after the writes
  were added next: they passed on three seeds of 400 runs, and are kept to stay that way. A device that
  is closed and opened again (a new database handle, store and sync on the same IndexedDB), and an
  edit that lands while a pull is in flight, passed the same way. The one thing that broke is a read limited
  to a window of dates, which the Worker does not do yet (docs/SYNC_ARCHITECTURE.md): skipped tests show it.
- `tests/library-song-model.test.ts` does the same for the songs of a library (`library-song-sync.ts`): three devices on IndexedDB,
  the real sync and `overwriteSong`, random chart edits, edits of a song's key, deletions and restores, syncs, lost requests and
  going offline; every device must end holding what the library holds, with no edit lost when each song is changed by one device,
  and no device left different without having been told of a conflict when they share songs. Its server is
  `tests/library-server-fake.ts`, which `tests/library-server-contract.node.test.ts` checks against the Worker's own handler
  as the setlists' is. It found two bugs, both fixed: a key change kept while a chart was taken was never sent (the ETag was
  cached after a pass that left it to send), and an upload whose answer was lost caused a conflict that does not clear (the
  device now remembers what it uploaded with no answer).
- `tests/pad-sets-model.test.ts` does the same for a device's pad sets (`pad-set-service.ts`: the list, the set chosen, each
  key's audio kept in the Cache API, and its own uploads, some beaten by another device publishing the same set in the middle of
  them), with other devices publishing, replacing and half-uploading sets against
  `tests/pad-server-fake.ts`, which `tests/pad-server-contract.node.test.ts` checks against the Worker through the page's own
  client. What the device holds for its set must be one version, and the newest once it has listed the sets again. It found
  a device mixing two versions of a set, and never catching up (docs/STORAGE_API.md, "A set replaced on another device").
- `tests/church-rules-model.node.test.ts` checks a church's rules for its people, teams and invitations (`worker/src/church.ts`,
  over the real migrations) against a model of them written in the test: four accounts do things at random, and each answer, and
  the church's members, teams, team people and live invitations after it, must be the model's. A church always has an admin,
  and everyone on a team is a member. Days pass on Node's mocked clock, so invitations run out (good for a week, kept until the
  next is made), with a small world of invitations to find what the large one takes thousands of runs for. People are not
  synced from devices, so this is their test, not a model of devices.
- `tests/overlay-sync-model.test.ts` does the same for what a person keeps for themselves (`overlay-sync.ts`; its two settings
  are a switch and how notes are named, with the values each takes), against
  `tests/overlay-server-fake.ts`, which `tests/overlay-server-contract.node.test.ts` checks against the Worker's handler. It found
  four faults, all fixed (docs/SYNC_ARCHITECTURE.md); the last, a deleted item coming back from another device, needed a small
  world of deletions to be found within the default runs.
- The encodings (`base64url`, `invite-code`, `check-import` and `zip`, each `tests/<name>.node.test.ts`) are checked
  against an encoder that is not theirs where there is one (Node's base64url, zlib's CRC-32 and inflate),
  and given what a person types or an email could hold: what is read is within its limits and reads the same again.
- `tests/chart-diff.node.test.ts` checks the detector (docs/DERIVED_CHARTS.md) on generated charts: a chart has no
  differences and no variations from itself, in any key once the shift is given; its sections shuffled, sung twice or broken
  in other places make no difference; a section of words the other has nowhere is told. Words of a section are made from
  syllables, and an extra section from letters the others do not use, so that it is certain to be missing.
- `tests/parser.node.test.ts` checks the ChordPro parser with a model: a chart is generated (directives, sections with a
  label and a note, lines of chords and words), written as ChordPro with any line ends, blank lines and indentation, and must
  be read back as it was; and any text is read without an error, losing nothing of a line but its brackets and spaces.
- `tests/chart-read.node.test.ts` checks the typed chart reader (docs/RECONCILE.md) with a model: a chart is generated as
  what it means (labels of every shape the library has, key changes on their own line, before and after a label, every kind of
  bracket, notes, a trailer) and written in any layout, and must be read back as that model, and as `ChordProParser` reads it
  . Any text is written back exactly, and its sections hold every line before the
  trailer, in order. A chord is one the transposer can move there and back; words in a bracket are not a chord.
- `tests/song-form.node.test.ts` checks a song's form from its chart (docs/RECONCILE.md) on generated charts (sections of
  every kind, numbered or not, lettered, continued with `~~`, with words or only bars): each written section is a variant of
  the one section its kind and number make, once; the guessed order keeps the written one and only adds a chorus (or a
  pre-chorus before one) that is written somewhere, after each run of verses and the last bridge, never where a chorus is
  written, and keeps verses written together together; a variant is told from its first by its words and chords.
- `tests/form-binding.node.test.ts` checks binding a lead sheet to a song's form (docs/RECONCILE.md): a song is generated
  (sections of each kind, numbered, lettered, with words of their own) and both a chart and a sheet made from it, so the
  right binding is known. Boxed by the chart's names, by names the chart does not have, or with verses under one box a row
  each, every part binds sure to its section; a box named for one section with another's words is a question, never bound
  sure to its name.
- `tests/pitch.node.test.ts`, `tests/tuning.node.test.ts` and `tests/instrument-pitch.node.test.ts` check notes and keys
  against the scales worked out in the test: a note named in any key reads back as the same note; a key signature makes its
  key's scale; the step between two keys is the nearest; and a chord shown as a shape, moved by the real transposer, sounds as
  the song's chord for every tuning, instrument pitch and capo. They found `noteName` spelling by the key's side, not its scale (docs/TRANSPOSING.md, "Naming notes").
- `tests/transpose.node.test.ts` is the first. Mutation-tested once with Stryker over `transpose.ts`
  (December 2026, a spike, not in the repo): the old examples killed 74% of mutants, the properties
  alone 63%, the two together 81%, and the committed mix (properties plus the examples that pin a
  choice) 81% with 300 fewer lines of examples. So properties do not replace examples one for one: what
  they miss is the lists and edge cases nobody states as a rule (the keys on offer, special chords).

## Realistic data

A test with a song or two does not find what a library of a church's size and age does. `tests/realistic-library.ts` makes
a library that looks like one: songs from SongSelect with CCLI numbers and copyright lines, charts typed by hand, variants
of a song, lead sheets, deleted songs, and weeks of setlists that use them. It is made from a seed (`generateLibrary(seed,
{ songs, weeks })`): the same seed gives the same library, and a failure names it. Its text is made from a small vocabulary,
so none of it is anyone's; do not add a real chart to it.

It is for two things the random-edit model tests cannot do:

- **Upgrades.** What a device remembers of a library, from when it last agreed with it, is made by the build it had then, and
  a build that changes what it stores (what is hashed: `docs/SYNC_ARCHITECTURE.md`) makes everything the device has not touched
  look different. `PAST_BUILDS` lists those builds; `installLibrary([{ db, as: build }], library, server)` puts the library on a
  device as that build left it, `moveServerOn(server, seed)` changes the library as other devices do (a key, where a song came
  from, a chart, a lead sheet, a deletion), and `library-upgrade.test.ts` then syncs and checks that the device took it all,
  with no conflict, and kept its own setlists. **When you change what the app stores or hashes, add the build you left to
  `PAST_BUILDS`**: the test is then run from it.
- **The random-edit model.** The song model test (`library-song-model.test.ts`) takes its songs from `generateLibrary`, a
  pool of five that the seed fast-check draws changes: so a song has an origin that can change, a lead sheet, a variant, as a
  church's does. With songs of one kind, the same faults needed five times the runs to find, or were never reached.
- **Where the devices begin.** Each run opens a fresh local IndexedDB database per device. Independent devices
  can be prepared together. The shared library is seeded once, and actions and syncs run in order so the seed replays
  the same sequence. The song model test starts each run with some of the pool already on the library and on every
  device, each device remembering them as a random build left them (`PAST_BUILDS`, or the current one), so a device that has
  not synced since an older build is in every run, and not only after an `update-build` action. It found, in 900 runs, a
  second fault in the fix for the 5 Dec one (a device's own deletion raises the library's version, which was taken for the
  library having moved on).
- **The setlist model.** `space-data-model.test.ts` also runs the setlists of a realistic library (`churchArb`): three weeks of
  them, with their times and names, entries with keys, tempos, notes and annotations, and edits over the songs that library has.
  A setlist holds a song once, by its id (the variants of a song share it, and sync merges entries by it), so the generator
  does too.
- **Size.** A library of a few hundred songs and a year of setlists, for what a sync, a search or a list costs.

One thing to know when you write one: the device's first sync after an update heals what the new build hashes differently,
for every song the library has not changed. A test that syncs once before it changes the library has hidden the fault it
meant to find (`library-upgrade.test.ts` found this out the hard way). The library must have moved on before the first sync.

Check that such a test can fail: take the fix out and run it. The upgrade test does fail with `legacyMetadataHash` left out of
the compare.

## The search, over many words

A search is tried with a word picked by hand, then another, and the next bug is in a word nobody
tried. So `search.node.test.ts` draws the words from the songs themselves (seeded: the same every
run) and checks what must be true of any search, which `search-properties.ts` lists: every word
of a song finds it, and so does each prefix of it as it is typed (a word begun, or the longer form
of a word the song has in a shorter one), a song is only given with something to mark or quote, the
songs given are exactly those a plain scan of the text finds (none missed, none unexplained), a
song found only by a letter wrong comes after every other, and a word begun is not taken for
another word. A failure names the search and the song. Changing the search rules: run it, and
break the rule on purpose to see that a property fails (a check that cannot fail is no check).

It runs on made-up hymns (public domain, `fixtures/search-hymns.ts`) everywhere, and on real
charts if you have some, as the emails do (above): unpack the `songs/` of a Chordless export into
`tests/fixtures/private/charts/` (copyrighted, so git ignores them) and run
`CHORDLESS_REAL_CHARTS=1 node --test tests/search.node.test.ts`. That takes ~12 s;
`CHORDLESS_SEARCH_WORDS=600` draws more words (~30 s), as you should when the search changes. It is
opt-in because real charts take other paths through the parser than the made-up ones, which moves
the coverage `just ci` checks (the coverage of what CI has).

## Real emails

The email importer (`src/js/import/email-setlist.ts`) is tuned on real emails from other leaders. They
can't be committed: the PDFs are copyrighted, and the emails have other people's addresses in
them. So they live in `tests/fixtures/private/`, which git ignores. Tests that read them skip when
it is empty, and committed tests use made-up emails of the same shapes.
`emails-private.node.test.ts` reads only the newest 5 (reading every PDF takes ~8s); set
`CHORDLESS_ALL_EMAILS=1` to read them all, as you should when the importer changes.

`scripts/download-emails.ts` fetches them from Gmail. It only reads: the token needs the
`gmail.readonly` scope and nothing else.

### Getting an access token

An access token lasts an hour, so this is done each time you download (a minute's work).

1. Open the [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/).
2. Under **Step 1**, scroll to "Input your own scopes" at the bottom, type
   `https://www.googleapis.com/auth/gmail.readonly`, and click **Authorize APIs**.
3. Sign in with the Google account that holds the emails, and allow read-only access to Gmail.
4. Under **Step 2**, click **Exchange authorization code for tokens**.
5. Copy the **Access token** (it starts `ya29.`). Don't use the refresh token.
6. When you have finished, revoke the access at
   [myaccount.google.com/permissions](https://myaccount.google.com/permissions) (the app is
   "Google OAuth 2.0 Playground").

A Google Workspace account may block this; use a personal Gmail account, or ask its admin.

### Downloading

Put the senders' addresses in a file, one per line (`#` starts a comment), outside the repository
or in `tests/fixtures/private/`, so the list is not committed either:

```
# worship leaders
jenny@example.com
pippa@example.com
```

Then, with the token in the environment (not on the command line, where your shell history would
keep it):

```
GMAIL_TOKEN='ya29.…' node scripts/download-emails.ts --senders-file tests/fixtures/private/senders.txt --dry-run
GMAIL_TOKEN='ya29.…' node scripts/download-emails.ts --senders-file tests/fixtures/private/senders.txt
```

It keeps emails from those senders with at least three PDFs attached (`--min-pdfs`), and saves
each, whole, as `tests/fixtures/private/emails/<date>-<id>.eml`. Run again later to fetch new
ones: those already saved are skipped. `--from a@x.com,b@x.com` gives addresses on the command
line instead, `--after 2025/01/01` limits the dates, and `--dry-run` lists what it would save.
The options are documented at the top of the script.

If you forward emails to yourself to import them, include your own address as a sender.

## Coverage

`just coverage` runs the node tests and the browser unit tests with coverage, and `scripts/coverage.ts`
merges the two: a line counts as covered if either suite ran it. It prints the totals and the files
with the most missing, and lists the source files no test loads (they are in neither report).
`node scripts/coverage.ts src/js/db.ts` lists the lines, branches and functions of one file that no
test reaches; `--all` lists every file. (The browser suite's own report is `coverage/index.html`.)
The end-to-end tests aren't measured.

The goal is 100%, and `docs/coverage-floor.json` holds the way there: for each file, how much is
still missing. `just test` fails if a file has more missing than that, or a new file has any. When
coverage goes up it says so, and `node scripts/coverage.ts --lower` records it: commit the floor with
the change that did it. (It is not lowered by itself because a few lines come and go with timing
from run to run, as a `setTimeout` that fires before the page is closed or not: a test that makes
that happen every time is a better test, and the file shows in the failure until then.) A fully
covered file drops out of the floor; when the floor is empty, coverage is 100%.

Code that is not worth covering is marked, with the reason after `--`:

    /* v8 ignore next -- iOS only: Chromium has no install prompt */      this line (`next 3`: three lines)
    /* v8 ignore start -- why */ ... /* v8 ignore stop */                  a block

(`node:coverage` and `c8` are read the same as `v8`.) The check fails for a mark with no reason.
Fair reasons: a branch TypeScript makes us write that cannot happen; a browser feature Chromium
cannot fake; start-up wiring that a Playwright test exercises. "Hard to test" is not one: change the
code so it can be tested, or write the test. Marks are counted in the summary, so they stay
visible in review.

## Mobile layout

The rule is in CLAUDE.md, "UI is fluid": nothing is laid out by a number made for one screen, nothing scrolls sideways on a 320px phone,
and a dialog's usual content does not scroll up and down on a 375 x 667 one.

- `tests/mobile-pages.ts`: the pages visited and the sizes (`MOBILE_VIEWPORTS`: 320 x 568, 375 x 667, 390 x 844). A page is a route name and
  an address, or says why it cannot be visited.
- `tests/mobile-layout.playwright.ts`: visits each page at each size, and fails if the page itself is wider than the screen. It then
  finds every `<app-modal>` in the page (through the shadow roots), opens it, and fails if its body scrolls sideways or the dialog is wider
  than the screen, naming the component and the dialog's heading. At 375 x 667 it also checks for vertical scrolling in the body.
  The create form includes the space selector. The sharing dialog is checked with guest access available and on the song list tab.
  The colour pickers are also checked for sideways scrolling when expanded.
  Only pages that show seeded songs or a setlist need the extra visit to prepare them. Include a new page in the seeded group if it
  needs that content for its usual layout.
- `tests/fluid-layout.node.test.ts`: every route name is in `mobile-pages.ts`; and no width, min-width, flex-basis or grid column in a
  component or the stylesheet is fixed at 240px or more (an `ALLOWED` entry says what keeps one on a screen).
- A dialog the sweep cannot fill (its content comes after data or a choice) has a test of its own at the sizes: the print dialog's, in
  `tests/setlist-print.playwright.ts`, also checks that it does not scroll up and down at 375 x 667.
- The first run of the sweep found two dialogs wider than a 320px screen (`app-modal`'s small and medium sizes had a fixed `max-width` in
  place of the cap that keeps them on the screen) and one that scrolled sideways (the chart colours dialog's rows).

