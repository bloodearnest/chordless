# Sync only what changed

Proposed follow-up to [#791](https://github.com/bloodearnest/chordless/pull/791). The current behaviour is in
[Sync Architecture](SYNC_ARCHITECTURE.md). This plan changes no running code.

## What success looks like

After the first sync, reopening a library with 500 unchanged songs should read **zero charts or scores**.
Editing one song should reconcile just that song, even after closing the app offline. When another device changes
one setlist, download that setlist and leave every other setlist alone. A device that missed months of changes
must still catch up without losing its own work.

Measure the song and setlist phases separately from sign-in, people, preferences and overlays. Those other reads
can still dominate the time from tapping Sync to completion.

## Why a cursor

Today `listSongs` in `worker/src/library-songs.ts` reads every song row. The Worker serializes and hashes
the whole response before it can return 304. The page remembers the ETag in memory. Reloading, editing a chart
locally or receiving a changed index can make `library-song-sync.ts` read and hash every local bundle again.
Setlists have a persistent ETag and outbox, but a changed response still contains the whole collection.

Keep `modified_at` for display and each record's `version` for rejecting stale writes. A timestamp can tie or be
assigned before a later write commits. A hard-deleted setlist has no row left to query. The activity history
covers library songs, has a different lifetime and does not order setlist writes. Use an opaque cursor containing
a stream identity, generation and monotonically increasing revision allocated when the write commits.

One stream covers a church's shared library or a Personal library. Each team's setlists and each personal
account's setlists have separate streams. Two teams of the same church share one song cursor. Access is checked
on every request through the existing team or personal route, including an empty response. A cursor grants no
access. Keep the live channel as a wake-up signal. Offline, resume, timer and manual sync all use the same pull.

## Delivery order

### 1. Measure and stop reading unchanged local files

Start here. This can ship with the current Worker and provides a baseline for deciding how much server work to do.

- Add counters for index rows returned, local bundles read and hashed, bundles transferred, setlists applied,
  full reads by reason and elapsed time per phase. Compare cold start, warm no-op, one edit and bulk import
  on small and large libraries. Include Worker rows read, bytes and p50/p95 time. Record counts and timings
  only, without cursors, titles, lyrics or file contents.
- In the local IndexedDB database, persist the last agreed remote version and hashes per song, the library ETag and a
  durable set of song UUIDs needing comparison. Mark each local edit in the **same transaction** as its
  song, chart or score write. Include imports, variants, deletes, restores, remaps and conflict resolution.
  Find every owner of a shared chart through an index. If a bulk operation cannot identify the affected
  songs, invalidate the library checkpoint. Events only wake the sync.
- Start with a full comparison on upgrade. On later reads, reconcile the union of locally marked songs and
  changed remote entries. A 304 still leaves local work to do. Keep an indexed local copy of the last
  remote metadata needed for three-way comparison or fetch those rows by UUID. Until that exists, request
  the full index when local changes are pending. Compare metadata as well as versions on a fresh index. Never read every chart to discover those changes.
- Give each mark a new token on every edit. Clear it only if the token still matches what was sent and
  the result has been stored. A concurrent edit, refused write, lost response, unresolved clash or remaining
  metadata upload must survive a restart. Preserve the existing checks for an upload whose response was lost.
  An old client, import or recovery path that could bypass tracking must force a fresh baseline.

**Exit check.** With the same 500 songs on two devices, a reload reads no bundles, a single chart edit reads
only its owners, and an offline edit made before closing the tab is sent after reopening. Measure the remaining
index cost separately. This step can still scan metadata.

### 2. Add an indexed library feed alongside the snapshot

Follow [Schema rules](SCHEMA_RULES.md) and [Migrations](MIGRATIONS.md). Keep whole reads for cheap collections.
Use measurements from step 1 to justify the extra writes and indexes for each stream.

- In the Cloudflare D1 database keep a revision counter per owner and an indexed latest change per record,
  ordered by owner and revision. Store only the record key, revision and whether it was removed. Read the
  current payload from the owning table. A hundred edits to one song need one marker. Soft-deleted songs
  remain song rows with their deletion state so they can be restored.
- Advance the counter and replace the marker atomically with each successful mutation. Prefer SQL triggers
  so older Workers, restores from history, bulk imports and administrative writes are covered. Prove rollback,
  owner cascades and multi-row writes with migration tests. Give every changed row a distinct revision.
  Preserve owner foreign keys and use an opaque historical key for a removed record. Purge markers with their
  owner. A move must remove from the old stream and add to the new one.
- Existing rows need no synthetic changes. A device without a cursor takes a complete snapshot with a cursor
  from the same consistent read. Ship this as an additive endpoint under existing authorization. Keep the old
  response shapes for released clients. Document the contract in Hono and regenerate OpenAPI.
- Return current song metadata for changed UUIDs. Fetch bundles only for missing content or a changed
  content hash that needs reconciliation. Keep the four-song limit and current integrity checks. Fetch
  creator details for affected songs in bulk, with separate invalidation for account name changes.
  Avoid a full `song-creators` read on each delta.
- Use the existing library lock, re-read the cursor after acquiring it and process songs before setlists.
  Never pass partial results to the full reconciliation loop. In particular, absence from a page must never
  cause an upload of a supposedly new song, clear an unrelated clash or erase a local record.

**Exit check.** A no-op pull uses an indexed head lookup. One remote song edit reads one marker and its
metadata, regardless of library size. Confirm with query plans and measured rows read, including authorization.
Compare the result with a full sync on an independent copy before enabling the feed by default.

### 3. Extend the feed to setlists if the measurements justify it

- Reuse the protocol with separate team and personal ownership. Capture hard deletes as explicit removal
  markers in the same transaction. Recreating an ID replaces its marker. Test a delete and recreation with
  the same record version so the new state is still applied.
- Add `SpaceDataStore.applyChanges` alongside `apply`. The latter treats absence from a complete snapshot
  as deletion. A delta touches only named IDs. Keep `setlist_local`, pending outbox entries, previous send
  attempts and the existing rule that an edit beats a deletion. Preserve team isolation in a shared library.
- Keep the initial import repair on the complete snapshot path. Keep the small team people list independently
  refreshed, including role changes, departed leaders and account renames. A setlist cursor cannot establish
  that the people list is current. Leave overlays and preferences on their existing paths.

**Exit check.** A changed setlist transfers no other setlists. Deleting one while another device edits it
converges under both delivery orders. A membership change without a setlist edit still reaches the device.

## Pull protocol and recovery

For example, a device at revision 40 asks for changes. The Worker observes head 43. Song A changed at 41 and
43 and song B changed at 42. With a page size of one, the first page returns B and a continuation after 42.
The second returns A and completes at 43. If A changes again at 44 before that second read, its marker moves
past the bound. The next pull after 43 will deliver A at 44.

1. Bind the continuation to the authorized stream, generation, last delivered revision and fixed upper bound.
   Read markers in ascending revision order within that bound, joining current rows consistently. Bound
   response bytes as well as record count. Only the final page may advance through the upper bound.
2. Apply setlist changes and their checkpoint in one local IndexedDB transaction. Song downloads span
   transactions. Save checked bundles first, then advance the checkpoint only after every item has been
   applied or durably queued for reconciliation. Reject stale checkpoint writes. A crash before checkpointing
   replays the page safely. If a bundle changes between listing and download, retry that UUID against fresh
   metadata. Never skip ahead to a head reported by a push or a live notification.
3. Only an explicit removal or an authoritative full snapshot can establish absence. Compare pending local
   additions against remote state before creating them. Keep a conflict visible until resolved and allow
   unrelated records and setlists to progress.
4. Keep removal markers initially. Before pruning them, record the oldest usable revision atomically with
   pruning. A cursor older than that floor, from a different generation, or ahead of the head requires a new
   snapshot. Reset on account or library replacement, repair or lost local state. Preserve unsent work.
   Authorization failures must stop access. A network error leaves the cursor intact for retry.
5. If an older Worker lacks the feed, use the existing snapshot protocol and invalidate the feed checkpoint.
   Rebaseline when the feed returns. Keep an explicit full repair path. Ordinary Sync should request changes.

## Verification and rollout

- Extend `tests/library-song-model.test.ts` and `tests/space-data-model.test.ts` with a full-sync reference
  device. Generate disconnected writes, equal timestamps, lost acknowledgements, deletes, restores, edits
  during a pull, page replay, two tabs, shared teams, changed permissions and interrupted upgrades. Compare
  final records, pending edits and clashes after reconnect. Include assertions on reads and bytes so a
  correct result that scanned the whole library still fails the performance test.
- Test old writers against the expanded Cloudflare D1 database, new clients against an older Worker and
  upgrades from supported local IndexedDB database versions with unsent edits. Refresh tags before
  `just ci` and report protected releases and direct upgrades tested in each implementation PR.
- Deploy additive storage first with readers disabled. Enable the Worker routes after migrations, then
  sample comparisons against snapshots at the same revision on test libraries. Roll out to Beta before
  Stable. Track mismatches, retries, resets, queue age, requests, rows read and end-to-end latency. Any
  divergence or lost edit blocks rollout. Disable the feed and rebaseline if needed. Keep old API support
  through the release and rollback windows.
