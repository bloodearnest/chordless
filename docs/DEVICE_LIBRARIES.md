# One database for each library on the device

A device keeps one local IndexedDB database for each **library**: `personal`, and `church-<church id>` for each church. A church's teams share its songs, so they share its database, and each setlist in it says which team it is of (`teamId`).

Before December 2026 there was one for each *space*, so a church with two teams was two copies of its library, downloaded, synced and listed twice.

**Status: on everywhere** since 2026-12-01, unless a device says not (`localStorage.libraries = '0'`, from the console), in which case it reads its old databases, without what was edited since. The words and the clean-up at the end are not done.

## How it works

- **The registry** (`libraries-db.ts`) is the `chordless` database: a record for each library, with the databases it was made from (`movedFrom`).
- **A team's space is a view.** The pages and the sync still work by space. `libraryScopeOf` (`library-scope.ts`) says which library a space is in, and `ChordlessDB(spaceId, origin, { library, teamId })` opens the library's database showing only that team's setlists,
  and writes `teamId` on them. Songs and people are shared.
- **A stream for each team.** A team's ETag and "has read everything" are a row of `space_data` of their own (`team:<id>`, `stateKey`), its read replaces only its own setlists, and its sync sends only its own edits.
- **The `spaces` database** still lists the spaces.

## Moving a device

Once for each library, on the device alone, when the app starts (`library-move.ts`, `library-start.ts`). No space is opened until it is done (`holdLibraries`), and one window does it at a time.

1. Make the new database. For a church, copy from each of its teams' databases the setlists (with `teamId`), what the device keeps of them, the edits waiting to be sent, and the people; and the library once. A song in two of them with the same uuid is the
   same song: the one with an edit waiting is taken, else the newer.
2. Check that every setlist, song, waiting edit and local state is there.
3. Only then record that the library has moved.

A move that is cut off starts again from the beginning, so nothing can be lost. The old databases are left alone. **What the server last said is not copied**: the new database has heard nothing from it, and an old "nothing changed" would be wrong.

**`syncAfter`** marks a library that should hear from the server before it is trusted. Online, the app shows a "syncing your library" screen with Skip. Offline it opens at once, with a note, and tries again at the next start. It never waits to be online: the app must
open in the middle of a service. Any later change to the local IndexedDB database that needs the server's word can use the same mark.

## Not done

1. **The words.** `spaceId` becomes a library's or a team's id, the stores `space_outbox` and `space_data` become `outbox` and `sync_state`, and the `spaces` database goes. The Cloudflare D1 database's `teams.space_id` becomes `team_id` (TODO, "schema").
2. **A later version deletes the old databases**, and with them the way back.

Two people who sign in to one device, one after the other, share its one `personal` database: ACCOUNT.md, "A device signed in as someone else".
