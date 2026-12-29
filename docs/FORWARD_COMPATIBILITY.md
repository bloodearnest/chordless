# Data from a newer version of the app

People update when they choose, so a church's devices are of many versions at once: on 28 December 2026, 15 versions synced in one day. What a
newer app writes is read, edited and sent back by older ones. One that sends a record back without what it did not know takes that from
everyone. (#926 found this for songs; the other ways were found and closed on 2026-12-29.)

## The rules

1. **Keep what you do not know, and send it back as it came**, at every depth. A record made again from the fields known goes through
   `unknownIn` and `withUnknown` (`src/js/unknown-fields.ts`). One that is only changed is changed with a spread (`{ ...was, steps }`).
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

`DATA_VERSION` (`src/js/data-version.ts`) is one number for all that is synced, raised by each field that is added to it. It says what an app
knows, and never what is allowed: nothing is refused, hidden or dropped for it, so an app that has the wrong one loses nothing. It is the app's,
not a record's: a record that a new app wrote may since have been changed by an old one. (Decided 2026-12-29.)

- **The device** reads its setlists again, whole, when the app has another than the one that last read them.
- **Each call to the Worker** says it (`X-Chordless-Data-Version`; none is 0), so that a field missing from what is sent can be told from one that
  was taken out.
- **Each span** has it (`chordless.data.version`, on the Worker's the sender's): when no device is below a version, its fields may be written.

A field that is added is listed in `ADDED_IN` with the new version. `tests/data-version.node.test.ts` fails for one that is not. It is not
`DB_VERSION`, which is the shape of the local IndexedDB database on a device, and cannot go back.

## Where a new field goes

Versions already out keep a new field in some places and lose it in others. `just released-sync` says which, for each it tests.

| In | Kept by versions |
| --- | --- |
| a setlist's `body`, an entry's `extra`, an annotation | all still in use: **put it here** |
| a song's bundle | from 2026.12.29.2 |
| an entry itself, inside `extra.structure`, a setlist's overlay beside `state` and `local` | from the release with this page |
| a setlist itself | the same, and the Worker needs a column for it: only what the Worker has to read |
| a song's details (`SpaceSong`) | the Worker needs a column, and keeps it when a sender leaves it out |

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

- A field beside `body` and `songs` on a setlist, or a new detail of a song, sent to a Worker that has no column for it (one that was rolled
  back) is dropped without a word. A JSON column for the rest would keep it.
- Versions published before these rules still lose what is in the places above. Only the Worker could prevent that, by putting back what a
  sender that does not know a field left out.
