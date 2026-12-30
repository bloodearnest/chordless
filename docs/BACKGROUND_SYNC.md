# Background sync

Rollout for [space sync](SYNC_ARCHITECTURE.md). The first goal is to send a saved setlist edit
even if the musician closes Chordless on the way out of church and only reconnects later. The second is
to have the next service ready offline. Opening the app, coming online, manual sync and live updates must
continue to work independently of background support.

## What the browser can do

Use [one-off Background Sync](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API)
on supporting browsers, initially targeting Chrome on Android over HTTPS. A registration asks the browser
to wake the service worker. It gives no deadline or guarantee of completion. Catch registration failures
even when the API exists. Keep foreground sync on iOS and everywhere else.

The Chromium test in `tests/background-upload.playwright.ts` uses a persistent profile because
registration is disabled in the default private context. It makes the page report offline while
the browser can still send a request. It waits for a real service worker upload, closes the last
Chordless tab, replies from a simulated server and checks the saved revision and empty queue.
Cold restart, real reconnection and Android battery restrictions still need phone testing.

## Checking this device

The **Background sync** row on **This device** checks browser permissions and reads existing
registrations for the current sign-in and spaces. **Enabled** means at least one upload or
periodic refresh is registered. **Available** means the browser allows one-off uploads and
none is scheduled. The detail distinguishes uploads from periodic refreshes. The row does
not request permission or schedule work. It refreshes on sync, on returning to the page and
every 15 seconds. Browser scheduling still determines when the worker runs.

[Watching background sync](OBSERVABILITY.md#watching-background-sync) explains how to see
registration checks, wake-ups and completed work across devices with reports enabled.

## Delivery order

1. **Send queued setlist edits.** Extract one bounded batch from the page's push loop. Share its selection,
   attempt recording, response validation and settlement between the page and service worker. Keep page
   notifications, telemetry, pulls and retries outside the batch. Then make the storage and authenticated
   transport adapters usable without a window and register a wake-up after an edit commits.
2. **Refresh upcoming setlists.** Try [periodic background sync](https://developer.chrome.com/docs/capabilities/periodic-background-sync)
   for installed apps where permission allows. Chrome chooses the frequency based partly on engagement.
   Prioritise the open setlist, today in local time, future dates soonest first, then older dates. Always
   send pending edits regardless of date. Fetch referenced songs before marking a setlist ready offline.
   Use the [change feed plan](CHANGE_FEED_PLAN.md) for moves across dates and deletions. Never pass a
   partial result to the full snapshot replacement path.
3. **Resume large song downloads.** Work in small interruptible batches. Prefer songs needed for upcoming
   services, then finish the library. Verify content before advancing a checkpoint. Reconcile a changed
   manifest on resume. Keep online import, conflict choices and source PDFs out of the worker.
4. **Show progress on return.** Read completed and remaining work on opening a view, then subscribe to
   updates. Distinguish queued, running, interrupted and finished work. A killed worker cannot signal
   completion. Recheck durable state and lock ownership before showing a job as running. Keep live charts clear.

## What runs today

A successful foreground sync confirms the signed-in account for a Personal or followed team space
on a device that has moved to libraries. The page remembers this for the single-account device.
The existing `space_outbox` store in the local IndexedDB database holds the edits. Its records have
no new fields. A cold launch offline leaves delivery to foreground sync until a read confirms the account.

When an edit commits offline or while hidden, a send fails to reach the network, or the page goes
into the background with work pending, the page asks the browser for a one-off sync. Repeated requests
for the same space and sign-in use the same tag. It contains opaque account, space, library or church
and team identifiers and the sign-in record's update time. No credentials, addresses or setlist contents
are included. Denied registrations leave foreground retries in place.

The service worker takes the same space lock as the page. If the session lock is busy it leaves
the work for the page. Otherwise it checks the sign-in record, space and permissions again, and
only opens an existing library at the expected version. The Cloudflare Worker checks the
[account on the request](API.md#account-checks-for-queued-setlists) and applies its usual access rules.

One wake-up considers up to 100 pending setlist changes, regardless of date. It sends one batch
with a 15-second request timeout. A song already in the base setlist needs no lookup. Newly added
songs need a previously synced version. Shared annotations go with the setlist. Private annotations,
imports and new song uploads wait for the page.

Accepted writes update the local revision and broadcast data changes to open pages. Newer edits
stay queued. Network failures, timeouts, rate limits and server errors allow browser retry. A
conflict, refusal, changed sign-in or missing dependency waits for the next foreground sync, which
also picks up any remaining batches. Live notifications and full refreshes still run on the page.

## Periodic refresh

After the first confirmed song index or setlist read, an installed app with periodic sync permission requests a
12-hour minimum interval per space, including followed teams where the musician is a reader.
Chrome decides when to run it and may skip it entirely. A visible window leaves sync to the page.
The worker uses the same locks and sign-in checks as uploads, then checks the account on the reply.

A conditional read transfers no setlists on a 304. A changed response still includes the whole
snapshot. The worker looks at today in local time and later dates, earliest first, applying up to
50 changes. An upcoming service moved into the past keeps its new date. Only an absence from a
complete snapshot can remove a synced upcoming set. A pending edit, even one queued during the
request, protects its setlist. Past-only changes, people and private overlays wait for the page.

The worker commits playable changes before asking for the song index. A key change, reorder
or shared annotation can arrive even if a large chart download stalls. For each setlist that
needs a missing chart, the worker keeps the last playable copy and remembers the first missing
song for this wake. As each verified chart commits, it rechecks the affected setlists, including
any newly queued edits, in the local IndexedDB database. An unrelated slow download can carry on.

Within the 50 changes, earlier services waiting on charts keep their places. After downloads
finish, later playable services can use any places left over. After any writes the worker clears
the foreground ETag so the page can reconcile everything left out.
The Chromium test simulates periodic permission and dispatch after the last tab closes. The actual
schedule and power restrictions still need verification on Android.

## Resuming song downloads

The page can schedule a refresh as soon as it receives the library index, including during
a first sync. A periodic wake checks the song index even on a setlist 304. It uses the current
snapshot to order songs by upcoming service date, or the local upcoming sets on a 304. It
then considers the rest in library order. The same library lock covers every team in a church.
A busy library leaves downloads to the active sync.

One wake considers up to 16 missing or changed songs, four at once, with a shared 15-second
network timeout. It checks the signed-in account on the index and every bundle, verifies the
song ID, revision and SHA-256, then uses the same parser and atomic save as the page. Each
commit in the local IndexedDB database includes ChordPro, optional MusicXML, song details
and the index entry. The existing library hash is the checkpoint. A later wake reads a fresh
manifest and skips completed content without opening every chart. No worker job record or
cursor is needed. A failed download leaves that song eligible on the next wake.

Local imports, edits, conflicts, deletions, shared chart files and metadata-only changes wait
for the page. The worker verifies the previous agreed content and metadata for a replacement,
then compares again inside the write transaction to protect an edit made during the fetch.
No source PDFs are requested. Initial setlist reconciliation still needs the foreground.

## Progress on return

Home, the library and account cards read the last chart count on opening, including offline.
Each library has one optional `chartProgress` on the `state` row of the `space_data` store in
the local IndexedDB database. Teams using the same library share it. The row holds counts, a
run ID and the sign-in timestamp. A different sign-in ignores it. Older versions can ignore
or drop the field. There is no version bump or change to the Cloudflare D1 database.

The page and worker start with the number of current chart hashes already saved out of the
non-deleted charts in the manifest. Each verified download updates that count in its own
chart transaction. The final commit removes the field and the usual status returns. A new
manifest replaces the estimate, so a song changed in the meantime can need downloading again.
Only the song hashes drive retries. A count cannot skip a download or advance a setlist ETag.

A full worker batch with work remaining leaves a null run ID (queued). Otherwise the page
checks for the run's Web Lock. While the lock is held the download shows as running. If the
worker or tab stopped, the last committed count shows as paused. A broadcast after commit asks
visible indicators to read again. They share reads, recheck on return and poll only while a run
appears active, since a terminated worker cannot announce that it has stopped. The foreground
song counter takes precedence during a long sync in the same tab.

## Release checks

Test two tabs and a worker racing, an edit during a write, a lost acknowledgement, a conflict, a refusal,
a missing song, a team switch, logout and a different account signing in before delivery. Verify that
unsupported and denied registrations leave foreground behaviour intact. On a real Android phone, edit
offline, close all app windows, reconnect and verify the revision from another device before reopening.
Repeat with a terminated worker and a large library. Check that reopening reflects actual progress,
retries preserve newer edits, and no other account receives data.
