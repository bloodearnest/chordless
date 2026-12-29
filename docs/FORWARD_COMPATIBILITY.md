# Data from a newer version of the app

People update when they choose, so a church's devices are of many versions at once: on 28 December 2026, 15 versions synced in one day. What a
newer app writes is read, edited and sent back by older ones. One that sends a record back without what it did not know takes that from
everyone. (#926 found this for songs; the other ways were found and closed on 2026-12-29.)

## The rules

1. **Keep what you do not know, and send it back as it came**, at every depth. A record made again from the fields known goes through
   `unknownIn` and `withUnknown` (`src/js/sync/unknown-fields.ts`). One that is only changed is changed with a spread (`{ ...was, steps }`).
2. **Left out is not deleted.** A new field that can be taken away says so (`null`, or `{}` for an overlay), and the Worker keeps one that a
   sender does not mention.
3. **Refuse only what is broken, too big or not allowed**, never what is unfamiliar. A field, a setting, a part of a document or a kind of
   annotation that is not known is stored.
4. **One record that cannot be read does not stop the others.** It is left as it is on both sides, is not taken for deleted, and is told of at the
   end (`PartlySynced`), once the setlists and what the person keeps for themselves have synced too.
5. **A version number is not raised for a field that is added.** `v`, `format` and the like say that the old readers cannot read it at all, which
   strands them: a new shape goes under a new name beside the old one.
6. **What was not known becomes known.** After an update the field is in what was kept, not where the new code looks. Setlists are read whole
   once more (`DATA_VERSION`, below), a song's bundle is taken again (`isFromBefore`), and an overlay is put in place
   (`takeWhatIsKnownNow`). Listing the field in the `..._FIELDS` object is what brings this about.

## The data version

`DATA_VERSION` (`src/js/sync/data-version.ts`) is one number for all that is synced, raised by each field that is added to it. It says what an app
knows, and never what is allowed: nothing is refused, hidden or dropped for it, so an app that has the wrong one loses nothing. It is the app's,
not a record's: a record that a new app wrote may since have been changed by an old one. (Decided 2026-12-29.)

- **The device** reads its setlists again, whole, when the app has another than the one that last read them.
- **Each call to the Worker** says it (`X-Chordless-Data-Version`; none is 0), so that a field missing from what is sent can be told from one that
  was taken out.
- **Each span** has it (`chordless.data.version`, on the Worker's the sender's): when no device is below a version, its fields may be written.

A field that is added is listed in `ADDED_IN` with the new version. `tests/data-version.node.test.ts` fails for one that is not. It is not
`DB_VERSION`, which is the shape of the local IndexedDB database on a device, and cannot go back.

## What the Worker puts back

An app from before 2026-12-29 drops what it does not know, and cannot be changed. So the Worker puts back, in what was sent, each field of
`ADDED_IN` that is newer than its sender's data version and is there now (`worker/src/put-back.ts`). A field that the sender knows and leaves out
was taken out. An overlay sent as `{}` is a deletion, and stays one. `chordless.put_back` on the request's span says what was.

The sender of a song is told the hash of what it sent, not of what is stored, and takes the whole song at its next sync. **This prevents the loss
and not all of the trouble:** an app from before 2026.12.29.2 that takes a song with a field it does not know sees its own copy as edited, and
says so if another person then changes the song. So a field of a song's bundle still waits until those are gone.

## What the Worker has no column for

The `unknown` column of `setlists` and `library_songs` (Cloudflare D1 database, migration 0041) holds what was sent beside the fields the Worker
knows, up to 32 KiB, and it is given back beside them (`worker/src/kept-fields.ts`). One that gets a column of its own later is read from
`unknown` until something is in the column. What a sender leaves out stays; one that takes a field away says `null`.

## Where a new field goes

Versions already out keep a new field in some places and lose it in others. `just released-sync` says which, for each it tests.

| In | Kept by versions |
| --- | --- |
| a setlist's `body`, an entry's `extra`, an annotation | all still in use: **put it here** |
| a song's bundle | from 2026.12.29.2 |
| an entry itself, inside `extra.structure`, a setlist's overlay beside `state` and `local` | from the release with this page; for older ones the Worker puts it back |
| a setlist itself | the same; the Worker keeps it in `unknown`, and gives it a column only if it has to read it |
| a song's details (`SpaceSong`) | all: a device does not keep it, and the Worker does, in `unknown`, when a sender leaves it out |

**First ship the version that keeps it, and later the one that writes it.** Between the two it is in `NOT_WRITTEN_YET` (`tests/everything.ts`),
and `just released-sync` says when every version it tests keeps it.

## Tests

- `tests/forward-compatibility.node.test.ts`: records with a new field of any value in every object (`tests/newer-app.ts`) go through the
  device, each edit, a merge and the Worker. All of them must be there after.
- `just released-sync` (in `just ci`): one of everything this version writes (`tests/everything.ts`) goes through each protected published
  version, is changed there and sent back. The fixtures are `Required<…>` of the types, so a field that is added has to be given a value, and
  is then tested. The versions are the protected ones, and the last of each day for two weeks (`oneADay`, `scripts/released-api.ts`). Before
  writing a new field, look at what devices run too (`service.version` in Honeycomb): one that was away for longer is older.
- `tests/space-data-sync.test.ts`, `library-song-sync-*.node.test.ts`: records that cannot be read, and what is read again after an update.

## What does not keep it, on purpose

- **The live channel** passes only the frames it knows, so that no content can travel on it (LIVE_SYNC.md). A new frame is a new type.
- **What comes from outside** (an email import, a share link, a file) is cut down to what is known. A received share is never sent back.
- **A backup, and a copy to another space**, leave out what is not known: it may name things of the library it is in. Restoring a backup keeps
  what is here.
- **A retired setting** (`RETIRED_PREFERENCE_KEYS`) is dropped.

## Not covered

- A field of a kind that is not in `ADDED_IN` is not put back: the Worker cannot tell it from one that was taken out.
