# Sync Architecture

Every space syncs with Chordless, through the Worker (`space-data-runtime.ts`). (Google Drive was how it worked until November 2026; that sync is in the git
history.)

For the proposed move from full reads to a change feed, see [Sync only what changed](CHANGE_FEED_PLAN.md).

## How a space syncs now

- **On each device:** IndexedDB, one database for each library (DATA_MODEL.md). The app works offline from this: a save lands there first.
- **On the server:** D1 keeps accounts, churches, teams, people, setlist and library metadata; R2 keeps charts, lead sheets
  and pad audio (docs/CENTRAL_STORAGE.md). Source PDFs stay out of routine sync.
- **The outbox:** a save puts its record in an outbox (`SpaceDataStore`), and `SpaceDataSync` sends what is waiting and
  pulls what changed (`space-data-runtime.ts` runs one per space: at start, after a save, on the live channel's "changed",
  and from the Sync button of a space's card).
- **A Personal space still linked to a Drive folder** moves by itself at its next sync once its person is signed in
  (`switch-to-chordless.ts`): what the device has goes up, what the server has comes down, and Drive is never synced again.
  Its files are left where they are.
- **A church's teams** share the church's library and keep their own setlists. A team's people and roles are the church's
  (the church page); the team's device copy syncs setlists, and a team that moved into its church is learnt of by a device
  that was away (`learnOfMove`).
- **[Background sync](BACKGROUND_SYNC.md)** lets supporting browsers send a queued setlist batch after
  the page closes and periodically refresh setlists and download verified charts, starting with today’s and upcoming services. Foreground sync still handles conflicts, imports, private overlays and missed work.
- **Live:** the channel carries only "changed" (which may name a setlist's id and its version number), never a setlist, chart or key (docs/LIVE_SYNC.md).

## The rules it is built on

Settled when setlists first moved to the Cloudflare D1 database (2026-11-20), and still what the code does:

- **It is not shaped like the Drive sync.** That was built around a list of changes because listing Drive was slow. D1 is
  not, so a space's setlists are read whole, with an ETag so that an unchanged space is a 304. (CHANGE_FEED_PLAN.md proposes
  a feed, now that libraries are bigger.)
- **No tombstones for setlists.** One that is missing from the answer is deleted, unless it has an edit waiting here. A
  setlist made offline is therefore never mistaken for one the server deleted.
- **A write names the version it was made from.** If the row has moved on, the write is refused and the answer holds the row
  as it is now. The `UPDATE` checks the version and a trigger on the table (`setlists_version`) refuses it too, so no code
  path can forget the rule.
- **On a conflict the device merges three ways** (`space-data-merge.ts`): the base it edited, its own record and the
  server's. A field changed only here is kept, and one changed only there is taken. Entries are matched by song id, and the
  server's order stands unless this person moved something. Where both changed the same field, the change made here is
  reapplied (it is the later one) and a toast says so.
- **An edit and its place in the outbox are saved together**, in one transaction. Edits of one record are combined, keeping
  the first base, and each has a new id, so that the answer to an older edit cannot remove a newer one.
- **Sent at once, with no delay.** Reconnecting, showing the page, the Sync button and the minute's tick try again. A Web
  Lock for each space stops two tabs sending together.
- **An edit that is refused for good is kept here** and not sent again by itself. The toast gives the reason and offers to
  try again, which sends what that sync was refused and nothing that was refused before it. What the server says next is still merged in, so one refused edit does not freeze a setlist.
- **A setlist says whether its changes have gone** (`src/js/sync/setlist-sync.ts`, `<setlist-sync-mark>`): in the list, in its header (also while it is played),
  and counted on This device. *Not synced yet* is one that waits, and is only said after ten seconds; *Not synced* is one that was refused, with why, and
  a Try again that sends that setlist alone; *Only on this device* is a change that is not the person's to make for everyone, which is no warning. (Until
  2026-12-29 a refusal was told once, in a toast: seven old setlists were refused for weeks on a phone that said it was up to date.)
- **Two copies of one chart become one.** If a device sends a song whose chart the library has under another id, the device
  points its setlists at that song and drops its own. A chart that differs by a word is another version, and merging those is
  for a person to do.
- **What a newer app wrote is kept and sent back**, and one record that cannot be read does not stop the others (FORWARD_COMPATIBILITY.md).

## A call has a time limit

A sync holds a lock on its space while it waits for the Worker, so a call that is never answered would hold up every sync of that space, in every tab.
`fetchInTime` (`src/js/utils/fetch-in-time.ts`) gives up: half a minute for the answer to begin and five for all of it, or ten and thirty minutes for a file
(pad audio, a PDF). `callWorker` uses it, and `lint/no-fetch-without-limit.grit` refuses a plain `fetch` in the page's code. A call that is given up is
a network failure to the automatic sync: it tries again by itself, and says so only when it keeps happening. A write that was given up may have been
made, which is the next section.

## When the answer to a write is lost

A write the server applied, whose answer never reached the device, is unknown to the device: the edit is still in
the outbox. If the person then changes things again, the next write conflicts against the device's *own* earlier write,
and a three-way merge from the version before it would take a field the person had put back as "unchanged" and keep the
server's value. So before each send the store notes the record it is sending (`attempts` on the outbox entry, the last five,
kept across the edits that replace the entry), and on a conflict it merges from a base in which every field, body key and
entry that the server shows as something sent before counts as it was sent (`baseAfterAttempts`, `space-data-merge.ts`).
Another device's edits to other things in the meantime do not hide it. If another device has moved newly added songs,
the merge uses their positions when first sent to tell that move from a later move here. An earlier attempt without the
additions cannot establish their order. The record of what was sent is dropped when an
answer is known. Found by `tests/space-data-model.test.ts`.

## A setlist deleted on one device and edited on another

An edit beats a delete, whichever device sends first, so that a late edit is never silently thrown away. If the delete
reaches the server first, the server answers the edit with "missing", and the store makes the setlist again from the edit
(a write with no version, as a new setlist is). If the edit reaches the server first, the delete conflicts, and the store
drops it and keeps the server's setlist (`settle`, `space-data-store.ts`); either way the person is told of a conflict. This
is for setlists: other records keep a refused edit as before. Found by the lifecycle property of
`tests/space-data-model.test.ts`, where the two devices had stayed apart for good.

## Reads limited to a window of dates (not used yet)

The device is ready for a read that answers only the setlists dated from a day on (`SpaceData.from`): it keeps a local
setlist older than that, and takes one inside the window that the answer lacks for deleted. The Worker does not do this
today: its answers have `from: null` and hold every setlist. If it starts to, one case breaks: another device moves a
setlist's date to before the window, and a device that holds the setlist reads its absence as a deletion and drops it,
though the server still holds it (until a read of everything restores it). `tests/space-data-model.test.ts` has this as two
skipped tests; they pass once the device does not drop what an answer lacks merely for being out of the window (for
instance by asking for everything before it drops one).

## The songs of a library

The sync of a whole space (`syncSpaceDataFor`, `space-data-runtime.ts`) puts the parts together: its songs, its setlists, then what the person keeps for themselves. `tests/space-sync-run.test.ts` runs it as the app does, with only the network faked.

A library's songs sync apart from the setlists (`library-song-sync.ts`; what is done with a song that is in both places is decided by `decideSong`, `song-sync-decision.ts`, from hashes alone, and done by `carryOut`): a chart and its lead sheet are one bundle with a hash, and a
song's details (its key, title, variant) have a hash of their own; the device remembers the hashes the library had when it last
agreed with it, and compares three ways. A change on one side alone is taken or sent; a change to the chart on both is a
conflict, the device's own kept, and told (`LibrarySongSyncConflict`; the clash is recorded on the song, and the person is asked which to use:
`docs/SONG_CLASH.md`). To spare the library the cost of a compare every minute,
the sync remembers the library's ETag and a later sync that finds it unchanged compares nothing, until a song is changed here
(`songsChangedHere`). A pass that leaves something of this device's to send (a song's details kept while its chart was taken from
the library) therefore does not remember the ETag: it would hide that from the next sync, and the change would not be sent.
Found by `tests/library-song-model.test.ts`.

**When the index changes**, this page still reads the local song records. It remembers the chart ID and
verified bundle hash for songs that agreed on the previous pass. If the chart link, version, hash, deletion
state and details still agree, the page skips reading the chart and score. A local song or score edit invalidates
its UUID. A chart edit invalidates every owner, including when a download replaces a shared chart. Another tab's
writes also invalidate the affected entries. A bulk change without IDs, a failed comparison, a racing edit or a
reload leaves the next comparison to check everything. The cache is in memory only. No chart text or score is
kept in it. The Worker still reads the full index to calculate its ETag.

**Progress during a long song sync.** After 600 ms the setlist list, song library, account cards and first
sign-in or library check can show how many songs have been processed. The total excludes verified bundles
that can be skipped. A song counts when its check, download or upload finishes. This measures work through
the song list, so a conflict can still need attention and setlists can still be syncing afterwards.
The indicator listens separately from the pages that reload setlists on sync status changes. A new count
does not make them read all the setlists. A live chart stays clear of progress messages.
On return, [saved chart counts](BACKGROUND_SYNC.md#progress-on-return) show how many charts
match the last manifest, even offline. This count excludes uploads and setlist work.

**An upload whose answer was lost** is the same fault as the setlists' (above), and has the same remedy. The library applied the
upload, the device never heard, so it did not know the version it had uploaded; after another edit it found the library's chart
was not the one it began from, and said that two edits were made offline: a conflict that did not clear, with the new edit never
sent. Now a song remembers the hashes it has uploaded with no answer (`libraryAttempts`, the last five, noted before the
upload), and a compare in which the library's chart hash, or its details hash, is one of them takes that as where this device
began (`agreedByUpload`); an answer, a download, or taking the library's details, drops them (the last since 2026-12-28: until then
another device that put the details back to what they were at a lost upload had its change written over). A conflict that is real (another device changed the chart
after the lost upload) is still told.

## What a person keeps for themselves (the overlays)

The overlay of each setlist (its state, the songs added for oneself), of each song (the choices made for it) and the settings
that describe the person sync through their account, to their other devices, as one document with a version (`overlay-sync.ts`,
`worker/src/overlays.ts`). A device keeps a hash of each item as it last sent or took it; a sync sends what changed here, takes
what changed elsewhere, and where both changed keeps what is here and sends it over the other. A write names the version it was
made from and is refused (409) if another device wrote first; the sync reads and goes again.

Three faults are fixed, all found by `tests/overlay-sync-model.test.ts` (the third, the settings', is after the first two):

- **A write whose answer was lost** (the same fault as the setlists' and the songs'): the server applied it, the device did not
  hear, and an item put back as it was since looked "unchanged here, changed there", and was taken from the server, losing the
  change. The device now keeps the hashes of what it sent with no answer (`overlay-attempts-<space>`, the last five for each
  item); an item on the server that is one of them is what this device sent.
- **Items taken, and then a write that fails**: what was taken from the server was applied but the record of it was kept only
  after the write succeeded. If the write failed, the next sync found the taken items "never sent or taken", took the stale
  copy here for the winner, and put it over what the server held, which was newer. What was taken is recorded as soon as it is.

Each item is a setlist's overlay (`setlist:<id>`), a song's (`song:<uuid>`) or **one setting** (`setting:<name>`): the document
holds the settings per key already, so a setting is an item of its own and two devices that change different settings both
keep theirs. (They were one item, `preferences`, which the second device to sync replaced whole: the first device's setting was
not on the server, and it kept it, taking the item without removing what it lacked and recording itself in step, so the devices
ended apart with no conflict told. A device that last synced before the change has a record of that one item, which would read
as the deletion of every setting; it is dropped when the record is loaded, and each setting is put together with what the server
holds as one never seen.)

- **An item that is deleted came back.** A deletion that took the last thing from an item (cleared a setlist's state, removed
  its last song added for oneself, a song's choices or a setting) took the item out of the document. Another device that still
  had it read that as "the server stopped showing it", which must leave it alone for a church the person has left, forgot it ever
  sent it, and sent it again; the first device then took it back. **A deletion is now said in the document**: a setting deleted
  is `null`, a setlist's or song's overlay with nothing in it is `{}` (a song that held only a capo, from an older build, becomes
  one too). A device that has not changed the item since takes the deletion and deletes its own; one that has changed it keeps
  its change and sends it, as for any item changed in both places. What the document leaves out is still only what the account
  cannot reach, and a device keeps that. The device remembers a deletion it sent or took (`deleted`, in place of a hash), so that
  it is not sent again. Deletions are kept in the document for good (it is bounded by the Worker's size check); an older build
  reads `{}` as an item with nothing kept, which is right, and leaves a setting that is `null` as it has it. Found by the
  overlay model; a small world of deletions finds it in about a dozen runs.

**What a stored hash is made of is a stored format.** A device keeps the hash of a song's chart and of its details from when it last
agreed with the library, and compares a new one at every sync. If a build changes what goes into the hash, a song the device has
not touched hashes differently from what it remembers, and looks edited here; with the library's copy changed too, that is a
conflict that never clears. This happened on 5 Dec 2026, when the origin fields (`importSource`, `generator`, `detection`) were
added to the details: every song from SongSelect on a device that had last synced before then. The device cannot rebuild what it
remembers (it keeps the hash, not the details), so a migration cannot put it right. Instead: keep the old definition as a
`legacy…` hash that the compare also tries (`legacyMetadataHash`; a side that matches what was remembered by either is
unchanged), add it to `PAST_DEFINITIONS` in `tests/library-metadata-hash.node.test.ts` with the hash it gave, and update the
golden values there on purpose, not to make the test pass. The old hash cannot see what it did not hash, so a song that matches
what was remembered by the old hash alone is *unchanged here* only if the library has moved on since they agreed (the version its index
gave is not the one the device has: not the version after the device sent a deletion of its own, which raises it): then the difference is the library's. With the library as it was, the difference can only be the
device's own, and is sent. (Found by the song model test: a device that changed only where a song came from, before its first
sync after an update, had that overwritten.) The song model test (`library-song-model.test.ts`) draws its songs from a
realistic library (`tests/realistic-library.ts`), has a device update its build (`update-build`) and a song's origin change
(`change-origin`), and is run with enough runs (300) to find these; a hand-written scenario of each is beside it.

Which fields are details, and in what order, is said once in `src/js/library/song-fields.ts`: one that is added is hashed only where it is set.

## What is not synced

Source PDFs, and what belongs to the device: fonts and sizes, the theme, keep-awake, the media player's settings and
state, which space is the default. A person's own overlays (a setlist's state, private annotations, songs added for
oneself, a song's sections) and the settings that describe them (what they play, the chart's colours, Nashville numbers,
unicode accidentals, plain note names, the Real Book style) sync through their account (`overlay-sync.ts`, `PERSONAL_PREFERENCE_KEYS`).

## Tests

`space-data-*.test.ts` (the outbox and sync of a space), `church-team-live.node.test.ts` and the other Worker tests (run
in workerd), and the Playwright tests. See docs/TESTING.md.
