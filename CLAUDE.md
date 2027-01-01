# Project: chordless

## Overview

This is a webapp for arranging a setlist of worship songs for church, showing the lyrics and chords for them.

The songs are input as chordpro files

Its key features:

- hide or show chords separately on each stanza
- hide or show each stanza separately
- transpose key
- one touch control (left/right -> change song, up/down -> scroll current song
- songs can be reordered
- smart layout/zoom to maximise the text size.
- works offline
- annotations on a chart ("drums in", "drop out here": `docs/ANNOTATIONS.md`)

Extra features I would like to add

- quick edit feature for quick song corrections

## UI

We will use an edit mode paradigm. That is, in normal or "live" mode, then
theres now way to make destructive changes. e.g. delete songs, or change keys.
To do that, you have to enter edit mode explicitly. This has several goals

- prevent mistakes in a live performance setting that could be disasterous
- common UI pattern for the app
- edit mode UI can be more complex/cluttered, and the normal mode is simple and minimal, to maximise information.

### UI is Lit components

Everything the app shows is a Lit component (`src/components/`, and the views in `src/js/views/`).

- What a component shows is in its `html` template and changes through its properties and state:
  not by reaching in from outside (`querySelector` into another component, setting `hidden`,
  `textContent` or classes on its parts). Code outside a component talks to it through properties,
  methods and events.
- No UI built by hand: no `document.createElement('div')` (or any plain element), `innerHTML`,
  `outerHTML` or `insertAdjacentHTML`. A dialog, a note or a message is a component, or part of one's
  template. Making a component and putting it on the page (`document.createElement('app-toast')`) is
  fine.
- `lint/no-hand-changed-ui.grit` enforces the first rule and `lint/no-hand-built-ui.grit` the second (`just lint`). What has to be done by
  hand (a `<script>` to load, a link clicked to download, an animation, what is placed by measuring it) says why with a
  `// biome-ignore lint/plugin:`.

### UI is fluid: never a fixed layout

A page or a dialog is laid out by its content and the room it is in, never by a number made for one screen. It never
scrolls sideways, on a phone as narrow as 320px, and a dialog's content never scrolls up and down on the smallest phone that
runs iOS 17 (375 x 667) in its usual state: a long part of it (a list of songs) is folded away or wraps, not squeezed.

- Lay out with what gives way: `flex-wrap`, `grid-template-columns: minmax(0, 1fr)` or `repeat(auto-fit, minmax(min(100%, 12rem), 1fr))`,
  `min-width: 0` on a flex or grid child that holds text, `overflow-wrap: anywhere` on titles and names, and caps (`max-width`,
  `min(400px, 90%)`), not a `width` or `min-width`. A fixed width of 15rem (240px) or more is refused by
  `tests/fluid-layout.node.test.ts` unless it says in `ALLOWED` what keeps it on a screen. A small control (an icon, a button) may have a size.
- **A page or a dialog that is added is tested on a phone.** `tests/mobile-layout.playwright.ts` visits every page of
  `tests/mobile-pages.ts` at 320 x 568, 375 x 667 and 390 x 844 (Chromium, and WebKit in its own CI job), fails on anything that
  scrolls sideways, and opens every `<app-modal>` on the page to measure it. A new route fails the node test until it is in that
  list (or says why it cannot be). A dialog on a page the test visits is opened by it; one that only has its content after something
  happens (data, a choice) also gets a test of its own at 320px, as the print dialog's (`tests/setlist-print.playwright.ts`).
- Run it with `just test-e2e chromium tests/mobile-layout.playwright.ts` (and `webkit` before a pull request that changes a layout).

### Pragmatic, not dogmatic: be permissive in the moment

Edit mode guards against *accidents*; it is not a rule about what users may do. People use the app
in ways we can't all model, and they are grown-ups: if they want to make a change, even mid-service,
they must be able to. Overly restrictive is an antipattern here.

- Don't remove an option because it "doesn't belong" in a mode. A late song, a key change, a
  fix to a chart: all must stay possible while live. Adding a song is always available, not
  behind edit mode.
- Protect with friction, not prohibition: a confirmation, a second tap, an undo, or edit mode for
  the risky or destructive things (delete, reorder). Never a dead end.
- Edit mode is for editing the setlist's contents (order, keys, and later BPM), not a gate in
  front of every change.
- Features that depend on how a group works (a leader pushing changes over a live session,
  `docs/LIVE_SYNC.md`) are opt-in: they add to what a lone user can do and never take it away.
- Read-only (a reader on a church team, or someone with a share link) should only stop writing
  back to sync, never local edits: a last-minute key change must work for them too. (A received
  share's page is still read-only, see the TODO.)

### Live use and messages

- Things must be changeable without stopping live/playback state (display preferences, section
  visibility, sounds, tempo, key): preferences are a modal that doesn't reload or change page. Only
  things so core that they should force a reload (authentication, choosing a space) may.
- It is a webapp, not a website.
- A failure the page has no place for (a save that did not work) is a toast: `toast()` in
  `src/js/toast.ts`, shown by `<app-toast>`. Never `alert()`: it stops everything, and a live
  setlist must not stop. One at a time, along the bottom (clear of the lyrics and the header),
  centred. An error stays until dismissed, with the reason behind "Details" and, where trying again
  is safe, a "Try again" button; anything else goes by itself after five seconds (fifteen if it offers something, such as Undo). It takes no focus,
  so the arrow keys and swipes carry on moving through the setlist. Behind a modal dialog (which
  makes the rest of the page inert) it can be seen but not pressed until the dialog is closed.

## Churches, spaces and copyright

Chordless may store song charts, lyrics, MusicXML, source PDFs and pad audio in its own R2 storage,
scoped to a church or personal library. The app no longer syncs with the user's Drive: a church's
teams are Chordless's, and a Personal space still linked to a Drive folder moves to Chordless at its
next sync (`docs/CENTRAL_STORAGE.md`). Source PDFs were never in Drive, so they are not moved with it.
Do not claim that content has moved before it has. Keep access private and authorize it against the relevant church or personal account;
an object key is not authorization. Anonymous shares are deliberately public to a holder of an
unguessable, expiring link, served through the Worker. Never send whole charts or PDFs to telemetry.

D1 keeps accounts, membership, roles, invites, the retained church register, library and setlist
metadata, checksums and references to stored content (and, for a week at most, the charts read from an emailed setlist: `docs/EMAIL_IMPORT.md`). Source PDFs remain immutable and outside routine
device sync. The live channel carries only "changed", which may name a setlist's opaque id and its version number (`rev`), a leader's "go to song N" and, so that devices can be counted, which setlist's opaque id a device has open: never a setlist, chart or key. Honeycomb may keep
fragments of titles or lyrics for its 60-day retention (`docs/OBSERVABILITY.md`). Update privacy copy
when behavior changes. The current implementation calls its personal and Team workspaces **spaces**;
the target model is churches with a shared library and teams, plus a personal space. Existing stored
names and IDs must remain compatible during migration (`docs/CHURCHES.md`).

## Two databases: say which

There are two kinds of database, and "the database" alone is ambiguous. In code, comments, docs, commit
messages and replies always call them the **local IndexedDB database** (the one in the browser on each
device: `ChordlessDB`, `db.ts`) and the **Cloudflare D1 database** (the server's: `migrations/`, the
Worker). Never "the device database" or "the server database" for one and a bare "the DB" for the other.
Names of stores and tables say which they are in (an IndexedDB *store*, a D1 *table*).

## Data that is kept but not committed

Backups, real charts and emails to test on, the preview's export and the log of test catches are in **one folder that every worktree
shares** (`docs/DATA_FOLDER.md`): `just data-dir` says where (`/data` in an agent VM), and the recipes use it by themselves. Put such files there, never in a
worktree. In code ask `scripts/data-dir.ts`, never a path of your own. Others are using it at the same time: do not delete or rewrite what you did not make.
It holds personal data and copyrighted charts: never commit, upload or publish any of it.

## Tech Stack

- we are using an offline first approach, with proper url navigation and page reload, handled by a service worker
- we are using newer css techniques to do the transition to avoid FOUC and other things.
- we are using lit for components
- we are using service worker
- we are using google sign-in; the songs, setlists and people are kept by Chordless itself (the Worker, D1 and R2), and the device keeps its own copy
- we are using cloudflare workers as out deployment, and wrangler locally

## Development Standards

- Use `just format lint test` to verify all changes (and `just ci` before a pull request: `docs/CI.md`). This runs formatting, linting (Biome, `tsc -b` over the tsconfig.*.json projects, knip for unused files, exports and dependencies, and a dry-run deploy of `wrangler.toml` that fails on warnings: `scripts/lint-wrangler.sh`), and all three test suites: node tests, browser unit tests (Web Test Runner) and Playwright tests.
- **Run every check, test and build as a `just` recipe (`just --list`), not by calling the tool.** Going direct (`node_modules/.bin/...`, `npx`, `npm run`, `node --test`, `tsc`, `biome`, `web-test-runner`, `wrangler`) is the exception, for what no recipe does, and you say so when you do it. The recipes you need while working: `just format`, `just check` (Biome, `tsc -b`, knip and `wrangler.toml`, no network), `just test-node [file...]`, `just test-unit [file...]`, `just test`, `just coverage-check` and `just ci` (`docs/CI.md`). When a recipe cannot run here (`just lint` stops at the dependency audit without the network), run the recipes that can (`just check`) and say which was not run; do not run its steps by hand.
- Never install or fetch npm packages yourself: no `npx <package>` that is not already installed, no `npm install -g`, no `npx @biomejs/biome` (it pulls whatever version is newest, not the pinned one, and has reformatted files and reported errors CI does not). The recipes use the `node_modules` the lockfile installed (`npm ci`, in the checkout you are working in: a git worktree needs its own (`just setup`), and never borrow the primary checkout's). If a tool is missing, `npm ci` there; if a package is needed, add it with `npm install` as a reviewed change to `package.json` and the lockfile.
- For API or stored format changes, follow [the rollout procedure](docs/MIGRATIONS.md#changing-a-stored-format-and-its-api).
  Refresh release tags with `git fetch origin --tags` before `just ci`. Report the releases and upgrades tested
  in the pull request. API retirement never removes a local IndexedDB database upgrade path.
- **Data from a newer version of the app is kept, sent back and stored, never dropped or refused** (`docs/FORWARD_COMPATIBILITY.md`; read it before adding a
  field to anything that is synced). A new field goes in a setlist's `body` or an entry's `extra`; ship the version that keeps it before the one that writes it. One record that cannot be read never stops the others.
- **Before adding or changing a table, column or index in `migrations/`, read `docs/SCHEMA_RULES.md`**: `STRICT` tables, declared foreign keys, no `''` for "not set", `WITHOUT ROWID` only for small rows, ULIDs for new ids, one table per kind of record, and how a migration is written and tested. A test fails a table that is not `STRICT` or a `*_id` column with no foreign key.
- How the tests are organised, and how to write them: `docs/TESTING.md`. The interface of the pad sets' storage: `docs/STORAGE_API.md`. Which folder of `src/js` a file goes in: `docs/SOURCE_FOLDERS.md`. How navigation works (the app is a single page): `docs/ROUTING.md`. Other design and architecture docs are in `docs/` too (`docs/CHURCHES.md` for churches, teams and roles, `docs/SPACES.md` for spaces on a device, `docs/SHARING.md` for share links, `docs/ANNOTATIONS.md` for typed notes on a chart, `docs/PERSONAL_LAYER.md` for who changes a setlist and what each person keeps for themselves, `docs/SYNC_ARCHITECTURE.md` for sync, `docs/MIGRATIONS.md` for changing the shape of stored data (the local IndexedDB database on a device, and the Cloudflare D1 database: roll forward only), `docs/OBSERVABILITY.md` for traces to Honeycomb (what is traced, the session and identity model, the Worker's telemetry route), `docs/ENVIRONMENTS.md` for dev and prod (two Google Cloud projects), `docs/CCLI.md` for what CCLI's and SongSelect's terms mean for the app and the licence number, `docs/LEAD_SHEETS.md` for lead sheets kept as MusicXML, `docs/PDF_CHARTS.md` for reading the chart in a PDF as ChordPro, `docs/CENTRAL_STORAGE.md` for how churches, teams, setlists, people, song charts, source PDFs and pad audio are kept by the Worker in D1 and R2 (built; the device keeps its own copy for offline use), and `docs/PERSONAL_LAYER.md` for what each person keeps and syncs privately through their own account, `docs/COPY.md` for the words the app says, which live in `src/text/en.ts` and are asked for with `t('name')`: never write user-facing text into code or a template).
- TypeScript (erasable syntax only: no enums or parameter properties, so Node and esbuild can strip the types) and Lit, built and served with Vite (with `@cloudflare/vite-plugin`, which runs the Worker next to it). There is no build in dev: Vite serves the modules as they are. Production is `vite build`. The Worker uses Hono for internal HTTP routing and OpenAPI contracts (docs/API.md). Keep the browser thin: no frameworks, no transpiling beyond what the browser floor needs. Dependencies are npm packages, imported by name and bundled by Vite
- Infrastructure that rarely changes is Terraform in `infra/` (`infra/README.md`): the Cloudflare zone side (Email Routing, the Worker's custom domain, DNS, TLS settings) and the Google Cloud project (APIs, API keys, service account). Deploys, and everything in `wrangler.toml`, stay wrangler's: do not move the Worker, its assets, bindings or secrets into Terraform. `gcloud` and `terraform` come from `mise.toml`
- The service worker is built as a classic script with the whole app precached (`vite-plugins/service-worker.ts`); see `docs/BUILD.md`; `docs/RECOVERY.md` for what a person does when the app does not start (the repair page)
- Use modern HTML/CSS/JS, within `.browserslistrc` (iOS/Safari 17.4, Chrome/Edge 120: devices up to about five years old, which can all update to that). Vite doesn't read it: keep `TARGET` in `vite.config.ts` the same.
- Always try to use browser native features as much as possible

## Branches and pull requests

Changes reach `main` only through pull requests (`docs/CI.md`): never commit to or push `main`.

- Work on a branch, `<agent>/<topic>` (e.g. `claude/pad-fades`), in a git worktree of your own (several
  agents work at once, and the primary checkout is the user's): inside the repository, in
  `.claude/worktrees/<topic>` (git-ignored; what `claude --worktree` makes), not next to it.
  **Run `just setup` in a new worktree before anything else**: it has no `node_modules` of its own, and
  tools then quietly use the primary checkout's, which can be a different version (the browser tests
  looked for a Chromium build that was not installed). It runs `npm ci`, installs Chromium and writes a `.dev.vars` of made-up values (`just smoke` needs one; a real one is left alone).
- Commit as you go, one logical step per commit; keep other people's uncommitted work out of them.
- **A commit message is short, and for a person.** The subject says what is different now, in plain words, for whoever uses what
  changed (the app; or, for tests and tooling, whoever works on it). Then a blank line and a sentence or two on why: what was wrong
  or missing. Not how: the diff shows that, and the rest (tests run, alternatives, file by file) goes in the pull request. No body if the subject says it all.
- Before asking for review: run `just ci` and the end-to-end tests of what you changed (`just test-e2e chromium tests/<file>.playwright.ts`), and push the branch. `just ci` leaves the performance check and most of the end-to-end tests to the pull request; `just ci-full` has them all, for a change that could break any page (`docs/CI.md`). A hook refuses `git push` and `gh pr create` until `just ci` has passed on the commit (`just lint-actions`, if only `.github/` changed: `docs/CI.md`): fix what fails, never work around it.
  **After a push, watch the pull request's checks until they are all done**, and fix what fails: some of it is only found there.
  Stacked PRs target the branch below them; merge from the bottom up without rebasing merely because
  a lower PR landed. Rebase only when changes or conflicts require it, then rerun checks.
  **Never merge `main` into a branch: rebase the branch onto `origin/main`** (`git rebase --onto origin/main <old base>` for one that was stacked).
  Open the pull request with `gh pr create`, ready for review (a draft only for a spike).
  **Its description opens with one to three sentences for a person** (what changes for them and why, and what to look at or decide), in plain
  words and the shortest that will do. All the rest goes in the `<details>` of the template, folded away. A check that failed, was
  not run, or a decision that is needed is said in the opening, never only in the fold.
- **Read the result of every check; never throw it away.** Do not send a check's output to `/dev/null`
  or run it and look only at the next one: a suite's failure then goes unseen and reaches CI (a removed
  component left two unused messages, which the node tests catch, and the node tests had been run with
  their output discarded). `just ci` stops at the first step that fails: read that step's failure lines, fix it and run it again.
  If it cannot run to the end here (the dependency audit needs the network), run the steps after that one as
  their own recipes (the `ci` recipe in the `justfile` lists them), each with its exit status and failure lines in view:
  that is no reason to skip any of them. Say a check passes only when its result was seen to; when one was not run, say so.
- **Log what a test catches**, once its cause is known: a real defect, or a test that was wrong or flaky (`just test-catch '<json>'`;
  the fields are in `docs/TESTING.md`, "The log of what the tests catch"). It is one file for all the worktrees, not in the repository: never make one in `docs/`.
- Never merge your own pull request. They are merged with "Create a merge commit": no rebase or squash.
- Nothing needs tidying at the end of a session: a new worktree starts from `origin/main`, not from the primary
  checkout. `just wrap-up` (bring the primary checkout's `main` up to date, list or `--prune` what has merged) is the user's,
  for now and then. Do not run it or ask for it as a routine: `--prune` also removes a clean worktree another agent is still in.

## Previewing a branch for the user (away from the computer)

When the user wants to try a branch on a phone or tablet, serve it (`docs/PREVIEWS.md`):

- Push the branch (or have it checked out in a worktree), then `just branch-preview <branch>`; it prints the
  `https://<machine>.<tailnet>.ts.net` address. `just branch-preview-status` and `just branch-preview-stop`
  say and end it. One preview at a time, always on the same address (so it stops the one before); its port is 8790, not 8787, so a `just serve` can run beside it.
- If the script says its port is in use, something else is on it (or an earlier preview did not stop).
  Tell the user, and do not kill a process you did not start.
- Give the user the address, and what to look at in the branch. Sign-in is Google, each time site data is
  cleared. A Personal space with no songs imports `test-data/test-export.zip` (in the data folder, `docs/DATA_FOLDER.md`;
  the user keeps it up to date): never commit it, upload it, or put it anywhere but that disk.
- Leave it running when you finish (the user is testing on it); stop it only if asked. A branch that raises
  `DB_VERSION` can break an older branch's data on that origin: say so if yours does.
