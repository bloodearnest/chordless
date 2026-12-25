# DATA MODEL

Chordless keeps song charts, MusicXML, source PDFs and pad audio in its own R2 storage, scoped to a church or
personal library, with their metadata in D1 (CLAUDE.md, "Churches, spaces and copyright"; docs/CENTRAL_STORAGE.md).
Each device keeps its own copy in IndexedDB, below, and works offline from it. (Before 2026-11-28 the songs were
kept in the user's own Google Drive and synced from there; Drive is gone, and a record keeps no link to a file: 2026-12-04.)

Each space (called "organisation" before 2026-10-20; some stored names still are) has an IndexedDB
database named exactly after its `spaceId`, with eleven object stores:

1. `songs` – flattened song variants (metadata only)
2. `chordpro` – raw chordpro text + hashes
3. `setlists` – setlist documents
4. `setlist_local` – local-only per-user state (not synced)
5. `people` – who leads the setlists (`docs/IDENTITIES.md`; since database version 10)
6. `scores` – the MusicXML of a song's lead sheet, one a song (`docs/LEAD_SHEETS.md`; `melodies` from database version 13, holding the score since 14, renamed `scores` in 15)
7. `pending_deletions` – Drive files to put in the trash, for a space that was linked to Drive (`docs/SYNC_ARCHITECTURE.md`)

8. `song_index` – the D1-shaped song metadata, keyed by variant UUID, usable without a local chart (v16)
9. `space_outbox` – pending D1 operations in ULID order, retaining their merge base (v16; replay comes next)
10. `pad_sets` – D1 pad-set metadata, without audio (v16)
11. `space_data` – D1 mode/probe, space data ETag and complete-history checkpoint (v17)

Songs, setlists and people carry an optional nullable `version` for D1; null/absent means they have
not synced with D1. The song index has its own revision, independent of the revision of a Drive file (only a space not yet moved has one).
Shared metadata sync reads server data and uses the durable outbox for moved Teams. Local edits and
queued operations commit together; records with pending edits survive server data updates.
A refused shared write stays local, with the refusal recorded on its operation. Indexed songs can
exist without a local `songs`/`chordpro` record. Chart and audio content stay in their separate
stores; only the index metadata is sent to D1 (a variant's `isDefault`, `variantOf`, label and where it came from are columns of
`library_songs`: migration 0015). Drive handles no collection any more: the existing Teams moved into a church
and a Personal space moves at its next sync. How the outbox works: [SYNC_ARCHITECTURE.md](SYNC_ARCHITECTURE.md), "The rules it is built on".

For a space still linked to a Drive folder, each record also carries the metadata of its Drive file (`fileRef`,
`fileModified`, `lastSyncedAt`, `syncedContentHash` (`_lastSyncHash` on older records), etc.). A space that has moved to Chordless leaves
its Drive files where they are, and its records keep these fields as they were.

## Song

Songs are flattened variants. Each record references its chordpro content by ID.
Fields stored in the `songs` store (per space):

- `uuid`: unique variant identifier
- `id`: deterministic key (CCLI-derived or normalized title)
- `variantOf`: uuid of the source variant (or null)
- `isDefault`: is this variant the default for its deterministic `id`
- `variantLabel`: friendly label (“Original”, “Simplified”, etc.)
- `chordproFileId`: FK into the `chordpro` store
- Metadata extracted from chordpro: `ccliNumber`, `title`, `titleNormalized`, `author`, `copyright`, `key`, `tempo`, `time`
- Import metadata: `importDate`, `importUser`, `importSource`, `sourceUrl`. **`importSource` is where a
  song came from** (SongSelect, a file, something pasted or typed), **never how it arrived**: not
  Google Drive (a sync), not a copy between spaces, not an import from a zip. Whatever carries a
  song keeps its source, its `importDate` and its `importUser` (`song-source.ts`: a recorded `drive`,
  `copy` or `import` is read as no source, which is empty; the version 8 upgrade empties them in
  existing databases, and the true origin of such a song is not guessed). There is no place yet for
  a person to write a source of their own.
- `created` (optional): who added it to its library and when, as the library's `song-creators` say. Sync writes it and never sends it.
  `importDate` is not that on a device that downloaded the song: there it is when the library's copy had last changed.
- `modifiedDate`: when this variant was last edited
- Sync metadata: `fileRef`, `fileModified`, `lastSyncedAt`, `fileProps`, `contentHash`

### ChordPro Store

The `chordpro` object store mirrors chord text:

- `id`: referenced by `chordproFileId`
- `content`: raw chordpro text
- `contentHash`: hash used for deduping + sync comparisons
- `lastModified`: timestamp of last edit (used when comparing with the copy on the server, and with Drive's for a space not yet moved)

### Scores Store

The `scores` object store (`ScoreRecord`) keeps the lead sheet of a song, keyed by the song's `uuid` (a
variant has its own). Derived data: it can be read again from a lead sheet PDF or a MusicXML file.

- `xml`: the MusicXML score, parsed when it is wanted (`readMusicXml`, a few milliseconds) into a `Score` (`src/js/score.ts`): measures, notes, lyrics, chord symbols, directions. Version 13 kept the parse; the upgrade to 14 clears those records
- `key`: the key the lead sheet is written in, as the chart names it (the MusicXML has a key signature, not a name)
- `contentHash`: hash of `xml`, so a change made here is found by comparing it with `syncedContentHash`
- `createdDate`, `modifiedDate`
- Sync metadata as the chart's: `fileRef`, `fileRev`, `fileModified`, `lastSyncedAt`, `syncedContentHash`
- `legacyFile`: its Drive file still has the name and properties from before the rename (`.melody.mxl`, `type: 'melody'`); the next sync that can write rewrites it and clears this. The upgrade to version 15 sets it on every record that has a file

In Drive it is an `.mxl` (zipped MusicXML) in the space's `songs` folder beside its chart, linked to it by `songUuid` in the
file's properties (`type: 'score'`; `'melody'` before the rename, still read). Deleting a song deletes its score and puts the score's file in the Drive trash.

Version 15 renamed the `melodies` store to `scores` (the records are copied, and the old store dropped), and the `kind` of a pending deletion of such a file from `melody` to `score`.

### Song Versioning

A chart can be fixed in place (`overwriteSong`; the editor for it is planned: `docs/VARIANTS.md`, "Editing a chart"), and the
fix reaches other devices by sync. An arrangement is a new variant with a new UUID. Variants provide:

- Each variant links back to the song it was copied from via `variantOf`
- Multiple variants of the same song (same deterministic id) can exist within a space
- One variant is marked as the default (`isDefault`) which is shown first when browsing
- "Official fixes" are just variants that are marked as the new default
- When two users edit different versions offline and sync, both variants are preserved; last updated wins for which is default
- Variants can be merged, renamed, made the default and deleted (`docs/VARIANTS.md`, "Versions and merging")

The goal is that every song the space has ever seen is available in
a single maintained per-space index of songs (stored in IndexedDB). If a song is imported that is already
present, the user is given the option to update to the new version, ideally
showing the differences.

## Setlist

A list of songs, with metadata and sync state:

- id: uuid
- date: date of the event (YYYY-MM-DD)
- time: time of the event (HH:MM)
- type: type of event (Church Service, Prayer Meeting, Event, Other)
- leaderId: the person who leads it (an id in `people`; none if absent). Before version 10 a setlist
  had `owner` (a name) and `ownerId` (an email); the upgrade made people of them, and a file in
  Drive that still has them is read the same way
- name (optional)
- createdDate
- modifiedDate

Each song in the setlist has metadata specific to this setlist:

- order: position in the setlist
- songId: the deterministic id of the song
- title, ccli: copied from the index on save and refreshed on opening, retained without a chart
- songUuid: the specific variant uuid chosen for this setlist
- key: transposition/key override for this setlist (optional)
- tempo: tempo override for this setlist (optional)
- notes: performance notes for this song in this setlist (older, plain text)
- annotations: the annotations on its chart shared with everyone who has the setlist (optional;
  `docs/ANNOTATIONS.md`). The user's own are kept on the device, not here

Setlists also store sync metadata: `fileRef`, `fileModified`, `lastSyncedAt`,
`syncedContentHash` (`_lastSyncHash` on older records). These fields are updated whenever a setlist is uploaded/downloaded from Drive.

Notes:

- When adding a song to a setlist, the user selects which variant to use
- A setlist cannot reference multiple variants of the same song
- Only song references (id + uuid) are stored in the setlist, not the full song content
- The setlist is stored as a single document locally in IndexedDB and synced remotely to Google Drive

### Local State (setlist_local)

There is companion local state that is only stored for the current user locally (not synced):

- setlistId: reference to the setlist
- padsEnabled: boolean
- padSound: selected pad sound
- clickEnabled: boolean (metronome)
- sectionVisibility: per-song section visibility states (which sections are shown/hidden)
- lastUsedDate: when this setlist was last viewed

The capo, the sections shown and private annotations are kept by song in localStorage instead (`setlist/local-state.ts`, `docs/STATE.md`).

This state is stored in a separate object store `setlist_local` (not synced to Drive) as it represents personal preferences for this device/user, not shared setlist data.

This state is populated from some per-user defaults when they first load the setlist.

## Space

A space owns a set of songs and setlists and is the target they sync to. Its model (personal and
team spaces, storage, isolation, rename, the default "Personal" space, copy/move) is in
[SPACES.md](SPACES.md); the per-space IndexedDB is the one described at the top of this file.
