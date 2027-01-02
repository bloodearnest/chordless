# Beta and Stable releases

**Status** — One channel is live. Release metadata and API retirement handling are in place.
[Staging immutable client bundles in R2](CI.md#staging-client-bundles) is opt-in.
Wrangler still serves one build to everyone. Separate channels and scheduled promotion are planned.

Under this design, Stable releases will go out on Monday mornings after Sunday services.
Changes that pass CI will ship continuously to Beta. A release makes an update available
without reloading an open setlist.

Both channels share [central storage](CENTRAL_STORAGE.md). The Cloudflare D1 database holds
metadata, setlists and personal overlays. R2 stores content such as charts and lead sheets.
The local IndexedDB database can hold the only copy of a new song or an offline edit.

## Choose a release channel

The **Release channel** setting lives in About and applies to the current browser or installed copy
of the app. It is a device setting, outside the account preferences that sync through D1.

| Choice | Behavior |
| --- | --- |
| **Stable** (default) | Receive weekly releases. Choosing Stable while running Beta requests a return at the next compatible Stable release. |
| **Beta** | Receive continuous releases, including tested local database migrations. |
| **Beta until next Stable** | Join or stay on Beta, then return at the next compatible Stable promotion after making the choice. Once the return completes, the setting becomes Stable. |

About shows the running release and any pending return. A missed Monday or an incompatible release
leaves the return pending. After an explicit request to leave Beta, skip ordinary Beta updates that
would raise the local schema again. A repair release can still raise it if needed. The temporary
Beta choice follows Beta normally while it waits for the next compatible Stable promotion.

If the promoted build is already running, complete the return without reloading. Otherwise prepare
the Stable build in the background and offer the usual update action once it is ready. Coordinate
across open windows so that an update in one window does not interrupt another setlist.

## Serve both channels on one origin

Use one production Worker API on `chordless.app`, with separate Stable and Beta pointers for the
client bundles. Sign-in, sync, D1 and live rooms are shared. Worker deployments affect both channels,
so a change to shared behavior must work with supported Stable clients even before Monday. Use a
server-side feature gate when a change needs a Beta trial before wider rollout.

Publish immutable bundles under `/releases/<build-id>/` in R2. The bucket holds public build artifacts
and release notes. Each bundle contains its shell, service worker and build-specific assets, including
deferred files and lazy imports. Verify the whole bundle before making it available through a channel
pointer. Serve immutable URLs with long cache lifetimes and return a 404 for missing assets. Keep
active builds and retain superseded builds for at least 90 days initially. This asset retention period
is separate from the API support window. Explicit build URLs keep the shell and assets together across
deployments. See [Cloudflare's version skew guidance](https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/).

Use a device cookie to select the channel for the shell and `/service-worker.js`. Serve those selectors
with `Cache-Control: no-store`. Keep the desired channel and pending return in local settings, and check
the target build's local database compatibility before opening a space even if the cookie was lost.
The installed app keeps its identity, root service worker registration, deep links and share targets.

The service worker precaches the full update before offering it. A failed download leaves the current
app usable. Keep prior release caches while open tabs need them, and preserve the existing pad and
incoming share caches. See [Build](BUILD.md) for the current offline lifecycle.

## Local migrations and Reset to Stable

Keep a forward upgrade path indefinitely from every local IndexedDB database schema shipped to
either channel, including intermediate Beta releases. The existing implementation starts at v14
([Migrations](MIGRATIONS.md)). API retirement never raises that floor. A device can skip releases
and upgrade directly without downloading intermediate builds or calling their APIs.

Before sync, preserve song IDs, local-only content, pending uploads, queued changes, deletion
records and their base revisions. Convert old queued changes to the current format. If another
device edited the same item, use normal conflict handling. If sign-in expired, keep the queue
while the person signs in again. Test interruption and retry at each migration step.

Beta can advance the schema ahead of Stable. An older build cannot open a newer schema. Check
compatibility before returning to Stable and ship a forward repair for a faulty migration. Test
both devices that took the faulty build and devices that skipped it.

**Reset to Stable** is a separate emergency action, available even if Beta cannot open a space. It
requires a connection. Fetch and verify the Stable build, check that it can read the song store, and
rebuild the D1-backed state in fresh local databases. Switch only after the checks and rebuild succeed.
Leave the song store in place. Retain the old Beta databases for recovery with their sync disabled, so
pending offline edits can be recovered deliberately without replaying them into D1. Tell the user if
those edits will be missing from the fresh copy. A failed check or rebuild leaves the existing data
intact and offers a retry. If Beta already synced bad changes to D1, disable the faulty write path
and repair the affected server records separately.

## Worker API support

### One contract per build

Each client build targets one global API major version. v1's URLs had no number,
and v2's are `/api/v2/…`. Introduce the next across the API on the next breaking change. Keep compatible changes
on the same version. Share Hono handlers where behaviour is unchanged and adapt only the differences.

The deploy build writes a client manifest inside `/version.json`. The channel-independent
`client.buildId` identifies the client files and compatibility metadata. `client.apiMajor`
records the contract. `client.indexedDB.version` is the space schema this build writes and
`client.indexedDB.oldestUpgradable` is the earliest existing space schema it can upgrade.
A fresh installation can create the current schema. The top-level `hash` also covers the
Worker, so it can change while the client stays the same.

Keep a copy of the client manifest with each future immutable release. The live URL
describes only the current deployment. It cannot identify a cached tab or supply the
history of protected builds. A promotion should record the source commit and promotion
time separately so promoting the same artifact preserves its identity.

The planned channel cookie selects a build. An open tab keeps using its own API URLs.

### Client release numbers

About shows the installed client’s CalVer, for example `2026.12.23.3`. This is the third
number reserved on 23 December 2026 UTC. A retry keeps the original date and number.
A failed rollout can leave a gap. Worker-only changes and promoting the same client
preserve its number. Show the channel separately when channel selection ships.

The production workflow embeds `client.version` and `client.buildId` in the cached HTML
shell. About, support details, speed test reports and browser telemetry read the running
page’s version even without a connection. **Technical details** shows the local IndexedDB
schema the client writes, its API major and the first 12 characters of its build ID.
The service worker cache key stays independent. See [release records](CI.md#client-release-records).

### Which versions stay live

Support every API required by **current Beta, current Stable, the previous distinct Stable
release and all available rollback targets**. Compute the union from release records. A skipped
Monday, failed promotion or republishing the same build leaves the grace period intact. There
is no fixed expiry. Retain additional versions if recovery or rollout needs more time.

| Successful release change | Beta | Stable | Previous Stable | Required APIs without other rollback targets |
| --- | --- | --- | --- | --- |
| Beta tries v2 | B (v2) | A (v1) | earlier (v1) | v1, v2 |
| Promote B | B (v2) | B (v2) | A (v1) | v1, v2 |
| Promote C | C (v2) | C (v2) | B (v2) | v2 |

[Rehearse the channel selection](API.md#checking-changes-against-older-clients)
with `just check-channels` before switching to independent channel pointers.

If A remains a rollback target after C ships, v1 stays live. A build ages out independently
of its API. An older build using a supported contract can still sync.

1. Deploy compatible additions to the Cloudflare D1 database and Worker before publishing
   a dependent client. Backfill and maintain both representations where necessary.
2. Keep an OpenAPI snapshot per supported major. Check each against its released contract
   and test real supported clients against the candidate Worker. Include offline replay,
   mixed-version edits, unknown fields, conflicts, revision checks and tombstones.
3. Before retirement, CI verifies that every protected build still works, including rollback
   targets. Block retirement on missing release records. Remove old storage only after every
   supported API and deployable Worker has stopped using it.

### Returning after an API retires

Keep the update, compatibility and [recovery](RECOVERY.md) paths available indefinitely,
independent of business API versions, sign-in and opening a space. Ship these controls to
Stable and verify direct upgrades before retiring the first contract.

On online startup check an uncached compatibility endpoint before starting sync. A confirmed
retirement pauses sync and offers **Update required**. The Worker must also reject retired
requests with `CLIENT_UPDATE_REQUIRED` before any write, including when support changes
mid-session. Keep the live setlist on screen. Preserve queued edits and stop background retries.
An offline start can still use the cached app. Remember confirmed retirement for that API across
restarts so reconnecting cannot resume retired writes. A failed check alone proves nothing.

A returning device takes a compatible update and migrates locally before resuming sync. A
failed download or takeover must leave the existing installation usable and offer a retry.
API retirement alone never calls for Reset to Stable. If Stable cannot open a Beta schema,
offer a compatible Beta repair first. Keep recovery and export accessible on migration failure.

## Build, promote and publish the changelog

- **Beta:** Keep CI and the existing infrastructure gates on `main`, including the scheduled catch-up
  for merges that do not trigger a push workflow. Build and publish the candidate, verify compatibility
  with supported clients, and smoke-test it before moving the Beta pointer. Compatible Worker changes
  continue to deploy through Wrangler.
- **Stable:** On Monday at **08:30 Europe/London**, select the latest eligible candidate that passed CI
  and Beta smoke tests by the cutoff. Verify it against the live API and promote the same artifact.
  Leave Stable in place if no newer candidate qualifies. Serialize pointer changes and record the
  source commit, artifact hash, schema compatibility, smoke result and promotion time. Alert on missed
  promotions and provide a manual path for urgent forward fixes. The schedule is a target because
  [GitHub Actions scheduled runs can be delayed or dropped](https://docs.github.com/en/actions/how-tos/troubleshoot-workflows#scheduled-workflows-are-delayed).
- **Release notes:** Ordinary merges and Beta releases need no formal changelog.
  At Stable promotion, [draft notes](CI.md#drafting-stable-notes) from the merged PRs and
  optional entries since the last successful Stable promotion. Review the draft for user-facing
  changes under **New**, **Improved** and **Fixed**. Omit changes reverted before promotion.
  A skipped Monday leaves the starting point unchanged. Publish the reviewed notes separately
  from the bundle and attach them to the promotion record before moving the pointer. If notes
  fail to generate or publish, leave Stable on its current release.
- **What’s new:** Show the running release's notes in About and offer a preview for an update that is
  ready. Keep the running notes available offline. A return from Beta on the same build should still
  show the Stable summary. Release notes use the existing update flow and add no notifications.

## Test the candidate on last weeks' state

**Status: agreed design, not built** (the real-church tier, and the browser-profile tier below it, which was added on 10 Dec
2026 after the song sync fault of 5 Dec and has not been agreed in detail). What exists is the pure test of an upgrade from
each past build, `tests/library-upgrade.test.ts`. A Stable release must open what a device already holds: the
IndexedDB database, local storage, Cache Storage, the service worker registration and the session
cookie. Before the Monday promotion, test the candidate against the browser state of the last four
Stable releases, so that a device a month behind is tried, and a skipped release does not matter.
`tests/db-upgrade.test.ts` already covers the IndexedDB schema version by version; this adds the whole
browser profile and the versions skipped.

There are two tiers, because the real church's state cannot go where a pull request runs (see Credentials):

- **Every pull request: a profile of a real old build, with made-up data** (below, "Tier 1"). Cheap, on Linux Chromium,
  and it needs no secret.
- **Weekly, before the promotion, and after each merge to `main`: a real church's state** (the rest of this section). The
  slow one, with real history, and it gates the Monday promotion.

The reason for both is 5 Dec 2026. A change to what a song's details hash was made, and a device that last synced on the
build before it had a song it had not touched that looked edited, so a song the library had changed too clashed on every sync,
for good. The model tests could not find it (no device in them held state from an older build) and no check here would have
either: the checks below say the database opens and nothing is lost, which was true. See
[Sync architecture](SYNC_ARCHITECTURE.md), "What a stored hash is made of".

### Tier 1: a real old build on made-up data, in every pull request

For each of the last four Stable releases, check out its tag, serve it, and drive it with Playwright over a library from
`tests/realistic-library.ts` (docs/TESTING.md, "Realistic data"): the old build itself writes the profile, so the state is
what it really leaves (IndexedDB, local storage, caches, the service worker), with nothing for us to emulate and nothing
private in it. Keep the profiles as CI cache entries or release assets, one for each release and engine, made when a Stable is
promoted and not at each pull request; they are tied to the engine, the OS and the Playwright version, which are pinned (a
change to a pin remakes them), and a guard test fails if one was made from a different shape of the generator's library. A pull
request restores each, applies the changes of "The library moves on" below, serves the pull request's build, and runs the
checks below, on Linux Chromium only. The pure test of the same thing, with no browser, is `library-upgrade.test.ts`
(`PAST_BUILDS`): it is quicker and runs in every unit run, and this tier is what finds what we did not know to put there.

**The state is a real church's, cloned and redacted.** It has the richest history. A scheduled job in the
Worker (the daily `scheduled` handler has the pattern; this one is weekly, before the Monday run) exports
**one church**, named by `STABLE_TEST_CHURCH` in `wrangler.toml` (an id; the maintainer's church to begin
with), into a bucket of its own, `chordless-testdata`. It selects the same rows and library files as
`just clone-church` (`scripts/clone-church-lib.ts`, which becomes the one code for both, over an interface
both `node:sqlite` and Cloudflare D1 satisfy), and **redacts people's names and emails before anything is
written** (a test fails if an address from the source survives in the output). The export has the shape
`clone-church --backup` already reads, so a computer can use it too. It leaves out source PDFs and pad
audio, which an upgrade does not need; charts stay, as they do in the church's own library.

**How a snapshot is made.**

1. Serve the current Stable build against a local Worker (the Vite plugin's local D1 and R2) holding the
   cloned church. Restore the previous snapshot's profile if there is one; otherwise start empty.
2. Sign in without Google: a script issues a session for a member (`issueSession`, against the local D1
   database) and the harness adds the `chordless_session` cookie to a Playwright persistent context.
3. Let the app sync and open songs, so most of the state comes from the server. A small script adds what
   only the device holds: display preferences, hidden stanzas, local-only edits and edits queued offline.
4. Save the profile (`userDataDir`) with the matching local D1 state, one snapshot for each engine
   (Chromium and Playwright's WebKit; the profiles are not interchangeable). A snapshot is made on the
   engine's own runner OS and Playwright version, which are pinned.

**How a candidate is tested.** For each of the last four snapshots, restore it, serve the candidate
against its paired D1 state, then against a fresh clone (the device is behind the server). Check:

- the update is offered and the new service worker takes over;
- the database opens and nothing is lost (counts, and named songs and setlists);
- the app opens with the network blocked afterwards, and old precache entries are gone;
- edits queued before the upgrade sync after reconnecting;
- a second window gets `versionchange` and lets go;
- **the device and the library agree, and nobody is told otherwise**: after the upgrade and a sync, no
  `LibrarySongSyncConflict` was thrown (the telemetry's `chordless.sync.song_clash` spans, none), no error toast is shown, and
  every song and setlist on the device equals the library's, apart from what only the device holds. A song that is merely
  not lost is not enough: the 5 Dec fault lost nothing.

**The library moves on.** What the clone holds a week later is what that week's use changed, which may not include the change
that breaks an upgrade (a song's origin, say, when a lead sheet was imported). So before the candidate is served, the harness
applies changes of its own to the cloned church, chosen by a seed that is in the failure message: a key, where a song came
from, a chart, a lead sheet added, a song deleted and restored, a setlist edited on the library's side. They are
`moveServerOn` in `tests/realistic-library.ts`, over the real handlers (the tests there use a fake checked against them), so
this tier and the pull request tier try the same.

For a supported contract, replay the snapshot's queued edits against the candidate Worker
using the old build. For a retired contract, verify refusal before any write, then upgrade
and replay the preserved queue with the new build. A guard test fails if the current build has an IndexedDB store,
local storage key or cache the snapshot's step 3 does not fill. Another fails if what the current build hashes or stores about
a song's agreement with the library (`libraryHash`, `libraryMetadataHash`) is not one of the definitions in `PAST_BUILDS`
(`tests/library-metadata-hash.node.test.ts` pins the details hash), and a snapshot's stored hashes are checked against those
definitions: a hash a real old build wrote is what `PAST_BUILDS` says that build wrote, so the table cannot drift from the
builds it describes.

**After a promotion.** Upgrade the newest snapshot on the build just promoted and keep it as the new
week 0; the oldest drops out of the four tested but stays stored. A rejected candidate saves nothing.

**Where it runs.** The cloning and the tests are the Monday promotion workflow's, and gate it. A
failure to restore or redact blocks the promotion; it is never a skip. The same harness runs
on a computer with `just stable-check`, which is quicker to debug than CI.

**Credentials.** CI never reads the live database or library, nor an unredacted copy of anything. Its
token reads `chordless-testdata` only (one redacted church), and a second reads and writes the snapshot
bucket, which is its own. Both buckets and tokens are Terraform (`infra/cloudflare/`), with expiry variables
that `just check-gh-secrets` checks, like the state bucket's. The tokens are in a GitHub environment on
`main`, which a pull request run never gets. The job runs inside the Worker, which already reads everything, so it
adds no reach there.

The library is small and the account is on the paid Workers plan, so the copy is expected to fit one
scheduled run (raise its CPU limit in `wrangler.toml` if it does not); chunk it only if it ever outgrows that. Another church's data, to look
into a reported problem, is `just clone-church --church <id>` from a local backup, not this job.

Not covered here: a real iOS device. Playwright's WebKit is not iOS Safari, which can evict a
site's data. A check on a real iPad stays a step before each promotion, and Beta devices are the
test on real state.

## Implementation order and checks

1. Add the release mechanism and compatibility controls with both channel pointers on the same build.
   Verify that existing installations upgrade and relaunch offline. Add the changelog entries, PR
   prompt and promotion checks before enabling independent channel releases.
2. Put the durable agent rules in `CLAUDE.md` (`AGENTS.md` points to it). Update [Migrations](MIGRATIONS.md)
   with the expand, migrate and retire procedure and [CI](CI.md) with the release steps. Add a PR
   compatibility section for changes to the API, D1 or IndexedDB. Ask which released clients were
   tested, how the change rolls out and, for retirement, which builds and rollback targets still depend on it.
3. Test the candidate Worker against every protected release. Cover
   queued edits on reconnect, direct Stable upgrades, intermediate Beta schemas, forward repairs and a
   reset that preserves an unsynced song and its ID. Test retirement with a device that skips several releases, including access to recovery when it cannot open a space.
4. Verify all three choices in Chromium and WebKit and on an installed iOS app. Include a skipped Monday,
   same-build promotion, several Beta releases in one Stable changelog, a reverted change, failed
   precaching, multiple open windows and offline relaunch. Check that a Beta publish leaves the Stable
   shell and service worker unchanged. Run `just format lint test` and `just ci` before rollout.
5. Enable the channel choices after the update and reset paths pass. Track update failures, missing
   assets, database open failures and sync errors by channel and build. Keep the ordinary release
   cadence separate from urgent repairs.
