# Spaces

What a space is today. (This page used to describe the Drive era: spaces as Drive folders, the owner's token, a service account. All
of that is gone, and is in the git history, `docs/SPACES.md` before 2026-12-04.)

A **space** is what a device keeps for one place songs and setlists come from: a local IndexedDB database (`ChordlessDB`), with a
record in the registry of spaces on the device. There are two kinds.

| | Personal space | A church's team space |
|---|---|---|
| Whose | one account's own | a team of a church: the church's library of songs, the team's setlists |
| Kept on Chordless | the account's personal library and setlists (D1, R2) | the church's library and the team's setlists (D1, R2) |
| Who may do what | the person | the church's roles: admin, writer (a worship leader), reader (`docs/CHURCHES.md`) |
| On a device | made automatically; moves to Chordless at its first sync once signed in (`switch-to-chordless.ts`) | made for each team the person follows (`team-memberships.ts`) |
| Sync | `docs/SYNC_ARCHITECTURE.md`, `docs/CENTRAL_STORAGE.md` | the same, through the church's routes (`worker/src/church.ts`, `team-setlists.ts`) |

A team is always a church's: there is no team of no church, no Drive folder behind a space, no invite code of a Drive team. People,
roles, invitations and teams are managed on the church's page (`docs/CHURCHES.md`); the old team-space routes and tables are gone
(`migrations/0031_drop_drive.sql`).

## Principle

Chordless keeps charts, lyrics, MusicXML, source PDFs and pad audio in its own R2 storage, scoped to a church or personal library, and
authorizes every read (`CLAUDE.md`, "Churches, spaces and copyright"). The live channel carries only "changed" (which may name a
setlist's opaque id and version), never a setlist, chart or key.

## Edit mode, and being permissive

A space is never taken off a device by the person: there is no "delete from this device" (a team that its church deleted goes by
itself; a reset starts a team afresh from Chordless). Deleting a setlist asks first and offers Undo. Nothing in live use is a dead
end (`CLAUDE.md`, "Pragmatic, not dogmatic").

## Read-only: local edits are never blocked

A reader of a church (or a space that is view-only) keeps what a person keeps for themselves (capo, tuning, pitch, section display,
annotations "just me", songs added for themselves), but is not the one who controls a setlist, so the key, tempo and order are shown
and not changed (`docs/PERSONAL_LAYER.md`, "Who controls a setlist"). Their changes are never pushed; a pull replaces a setlist with
the leader's version and puts back what they added for themselves.

## Copy and move between spaces

A setlist can be copied or moved to another space on the device (`space-transfer.ts`): its charts are copied, its leader added there if
need be, and a move removes it from the source. A church's teams share their church's songs, so a move between two teams of a church
needs no chart copied (it is refused by the page where it makes no sense).

## Export and import

The This device page's data section (`docs/CHURCHES.md`): a person's own Personal library, and, for a church admin, the whole church (songs,
setlists, teams, people) can be exported to a zip and imported again; an import adds what is missing and deletes nothing, and lists the
people in a church's file who are not members yet, to be invited one by one.

A newly imported chart keeps its song's CCLI number if the chart text omits it, along with the generator version and lead sheet
comparison saved on the chart. Those details let a generated chart stay with its song and preserve any recorded differences
between the chart and its lead sheet. The order the song is sung in (its form, with what a leader set) goes with it too, and the
text an edited chart had before the edit (`songs/….before-edit.cho`), as they do when songs are copied to another space.

"Reset from this export" puts the songs and setlists here back to what the file has (`src/js/spaces/space-restore.ts`). A song keeps its link to
its library, so it is sent as an edit of the song. What an older file does not say, such as the order sung, is left as it is here.

What each field of a song is, and whether a backup holds it, is said once, in `src/js/library/song-fields.ts`, which the sync reads as well.
Copying names the fields for itself. `tests/song-copies.test.ts` sends a song with every field each way: a field added to
`SongRecord` does not compile there until it has a value, and is then lost by a way only if the test says why.

## Where it is in the code

`src/js/spaces/space.ts` (the registry), `db.ts` (a space's database), `team-memberships.ts` (the teams the person follows),
`space-data*.ts` and `library-song-sync.ts` (sync), `worker/src/church.ts`, `team-setlists.ts`, `personal-setlists.ts`,
`library-songs.ts`, `library-pads.ts` (the Worker's side).
