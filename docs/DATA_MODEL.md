# Data model

What a device keeps, and the shape of a song and a setlist. The types are in `src/js/data-types.ts`, which is what counts; this page says what is not obvious from them. What the server keeps is in
CENTRAL_STORAGE.md, and how the two are kept in step in SYNC_ARCHITECTURE.md.

## The local IndexedDB databases

| Database | What it holds |
|---|---|
| `personal`, `church-<church id>` | a library: its songs and setlists, in the stores below (DEVICE_LIBRARIES.md) |
| `chordless` | which libraries this device has |
| `spaces` | the spaces: Personal, and one for each team (SPACES.md) |
| `shared-with-me` | setlists received by link (SHARING.md), in the same stores |
| named by a space's id | from before there were libraries: left as they were, and not read |

The stores of a library (`src/js/db-schema.ts` makes them, `src/js/db.ts` reads and writes them; the version is `DB_VERSION`, `release-versions.ts`):

| Store | Key | What it holds |
|---|---|---|
| `songs` | `uuid` | a record for each version of a song, without its chart |
| `chordpro` | `id` | the text of a chart (a song's `chordproFileId`) |
| `scores` | `uuid` | the lead sheet of a song, as MusicXML (LEAD_SHEETS.md) |
| `song_index` | `songUuid` | who each song is, as the server has it, whether or not its chart is here |
| `setlists` | `id` | setlists, with their songs |
| `setlist_local` | `setlistId` | what this device keeps of a setlist: its pads and click, and when it was last used |
| `people` | `id` | who can lead a setlist (IDENTITIES.md) |
| `space_outbox` | `id` | edits waiting to be sent, each with what it was made from |
| `space_data` | `id` | where the sync of each team stands: its ETag, and whether everything has been read |
| `pad_sets` | `padSetId` | the pad sets there are, without the audio |
| `pending_deletions` | `ref` | nothing: from Google Drive, and no longer used |

Pad audio is in the Cache API. The sections shown, capos and private cues of a setlist's songs are in local storage (`setlist/local-state.ts`, STATE.md), and sync through the person's account (PERSONAL_LAYER.md).

A record from before December 2026 can still carry fields of its Google Drive file (`fileRef`, `syncedContentHash` and others). Nothing reads them.

## Names

A song's alternatives are its versions, and what is written on a chart is a cue, everywhere: in what is stored, synced, shared, printed and backed up. Until January 2027 they were a
"variant" and an "annotation", and these fields were named so:

| Now | Until January 2027 |
|---|---|
| a song's `versionOf`, `versionLabel` | `variantOf`, `variantLabel` |
| a setlist entry's `cues`, and those in a person's state of a setlist | `annotations` (in the state, `notes` until 2026-11-06) |
| `cue_private`, `cue_shared`, `cue_tint` in the chart colours | `annotation_private`, `annotation_shared`, `annotation_tint` |
| the preference `font_cues` | `font_annotations` |
| the kind `version`, and the field `version`, of an entry of a library's history | `variant` |

What still knows the old names, and why:

- **`src/js/old-names.ts`** reads them in a backup someone kept, and in what the Cloudflare D1 database had from before (`setlists.songs`, `account_overlays.body`, `activity`). `0043_stored_names.sql`
  gives those rows the names of now. Once it has been applied and no old name is left, the Worker's use of it goes, and a backup's stays.
- **`src/js/storage-names.ts`** gives a device's local storage the names of now, once, when the app starts; **`db-schema.ts`** does it for the local IndexedDB database (version 18 for the songs and
  setlists, 19 for `song_index` and what waits in `space_outbox`).
- **The text that is hashed of a song's details** has `variantOf` and `variantLabel` for ever (`hashedText` in `song-fields.ts`): every device remembers that hash, and another name would make each song look changed.
- **What a device last synced of a person's own things** is remembered as a hash too. `overlay-sync.ts` knows one that was made with the old names, so an update sends and takes nothing by itself.

## Song

- **`uuid` is one version; `id` is the song.** `id` is worked out from the CCLI number, or the title where there is none, so every version of a song has the same one (`ccli-…`, `title-…`).
- **`versionOf`, `isDefault` and `versionLabel`** say which version it was made from, which one is used when nobody chooses, and what it is called.
- **`importSource` is where a song came from** (SongSelect, a file, something pasted), **never how it arrived**: not a sync, a copy between spaces, or a zip. Whatever carries a song keeps its source, date and importer (`song-source.ts`).
- **`importDate` is not when it was added**, on a device that downloaded it: there it is when the library's copy last changed. `created` is when it was added and by whom, as the library says. Sync writes it and never sends it.
- **`libraryHash`, `libraryMetadataHash` and `libraryAttempts`** are what this device last agreed with the library, and what it has sent with no answer. What goes into those hashes is a stored format (SYNC_ARCHITECTURE.md).
- **`libraryClash`** is set where the song was changed here and in the library, until the person chooses (SONG_CLASH.md).
- **`form`** is its sections and the orders they are sung in (RECONCILE.md).

A score is derived: it can be read again from its PDF or MusicXML. It is kept as text and parsed when wanted, as a stored parse would go stale when the reader improves.

## Setlist

- **`teamId`** says which of a church's teams it is of. A Personal one has none.
- **`leaderId`** is a person, or `leaderName` is a name in words; never both (IDENTITIES.md). `owner` and `ownerId` are from before people, and read once.
- **`note`** is the leader's note on the whole setlist, for everyone (CUES.md). Read it with `setlistNote`.
- **`createdBy`** is who made it, which is not who leads it. Nothing decides by it.

An entry names a song (`songId`), the version chosen (`songUuid`), and what is this setlist's own: its place, key, tempo, `structure` and shared `cues`. A song's chart is never copied into it.

- **`key` and `tempo` are copied from the library when the song goes in** (`libraryKey` and `libraryTempo`, `setlist-entry.ts`), whatever adds it, so that changing a song's in the library changes no setlist there is (decided 2026-12-28).
  Either is null in an entry from before that was so everywhere, and where the song had none: such an entry shows the library's, and `replaceSong` gives it what it showed before it changes that (`keepShown`).
- **`songUuid` is what an entry plays, and `songId` may be out of date**: a song that is merged into another takes its id, and the setlists of the church's other teams still name the old one.
  An entry whose id has no song is played by its uuid (`songOfEntry`).

- `title` and `ccli` are copied from the song, so that a setlist can be read on a device without it.
- `notes` is what an email said of the song, shown as a cue for everyone until it is made one (CUES.md).
- `local` marks a song a person added for themselves. It never leaves their account.
- The capo is the person's, not the entry's.
