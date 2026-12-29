# What Chordless keeps on the server, and where

The Worker keeps metadata in the **Cloudflare D1 database** and files in one private **R2 bucket**. Each device keeps its own copy for offline use
(DATA_MODEL.md), and the two are kept in step by the sync (SYNC_ARCHITECTURE.md). Nothing is kept in Google Drive: that ended in December 2026, and the only thing left of it
is that a Personal space still linked to a Drive folder moves here at its next sync once its person is signed in (`switch-to-chordless.ts`).

| What | Where | Whose |
|---|---|---|
| Accounts, logins, sessions | D1 | ACCOUNT.md |
| Churches, members, teams, invitations | D1 | CHURCHES.md |
| Setlists, with their songs as a JSON document | D1, `setlists` | a team's or an account's, exactly one of the two |
| The songs of a library: title, CCLI number, key, version, form | D1, `library_songs` | a church's library or an account's |
| Their charts and lead sheets | R2, `library/<library>/songs/<song>/<hash>.json` | the same |
| Source PDFs | R2, `library/<library>/song-pdfs/<song_id>/…` | the same |
| Songs waiting to be imported, for 30 days | D1, `account_song_imports`, and R2, `account/<account>/imports/<import>/…` | an account's (IMPORT_WIZARD.md) |
| Pad sets | the list in D1 (`libraries.pad_sets`), the audio in R2 | the same (STORAGE_API.md) |
| What a person keeps for themselves | D1, `account_overlays`, one document an account | PERSONAL_LAYER.md |
| Share links | D1, `shares`: a permission, not a copy | SHARING.md |
| Each change to a library, and to who is in a church | D1, `activity` | LIBRARY_HISTORY.md |

The tables are in D1_SCHEMA.md.

## Who may reach it

**An object's key is not permission.** The Worker checks the church membership or the account on every read and write, and the bucket has no public access. Keys start with the library's id.

**Songs are not copied between churches or into another library**, except in the promotion below, and a chart received in a share stays in the share (CCLI.md). A setlist uses only songs of its own library: its
church's, or the person's.

**Administration online, setlists offline.** Two kinds of change, kept apart:

- **A church's administration** (its people, roles, teams and invitations) is changed on the server first. The device keeps only what a sync brings, and never writes it: a church team's database refuses to save a
  person except from a sync (`ChordlessDB.churchAdmin`). **Importing songs** is online only for the same reason.
- **Setlists** are made and edited on the device, queued, and sent when there is a connection. What is sent is always something the server takes, so a setlist edited offline can always sync.

## Song content and immutable PDFs

A song's content is one JSON **bundle**: `format: 1`, its `chordpro` and its `musicxml` (or null), and for a song that was edited, `base` and `editedFrom` (the chart before the edit, and its hash) and `baseMusicxml` (the lead sheet before it). An edit is copy on write: the edited chart and sheet are whole, beside the whole of the originals. D1 keeps the bundle's SHA-256, its key and a version.

- **Bundles are never overwritten.** The key is the hash of what is in it. The object is written first and then the row, only if its version is the one expected, so a write that fails or loses a race leaves an object
  nobody refers to, and never a row that points at nothing. Every version stays, which is what the history restores from.
- **A device keeps the fields of a bundle that it does not know**, and sends them again as they came (`ChordProRecord.unknown`; 2026-12-29). Until then it made the bundle again from those it knew, so a song with a new
  field looked changed there, and was sent with the field gone. The hash goes by the order of the fields: a new one goes last.
- One bundle for a song means that editing its chart and its lead sheet at the same time is a clash (SONG_CLASH.md). That is accepted.
- A device that lacks a chart shows the song as missing. It does not remove it.

**A source PDF** is kept as it came, apart from the bundle, and is never part of a device's sync (`worker/src/library-pdf.ts`). It belongs to the song, not to one version of it.

- The newest import is the song's PDF. Each is its own object, under a key that sorts newest first, so a mistaken import can be undone and two at once do not clash. Who imported it, how and when are the object's own metadata.
- The same PDF again, or another that reads as the same MusicXML, is kept nowhere: it is no change.
- PDFs are staged first, for three days at most, while the person decides about the import.
- **Who may:** any member of the church may download one; a worship leader or admin adds one by importing.
- **Not built:** a screen for older PDFs; a report when one cannot be read (the error, the reader's version and ids, never the PDF); and **reading them again** with a better reader, by an admin or by a job of ours after a release, for the
  current PDFs and those that failed. A new reading that works becomes current. One that fails leaves the lead sheet alone. Neither touches the ChordPro.

## Infrastructure

Terraform (`infra/cloudflare`) makes every bucket and database, and nothing else does. `wrangler.toml` names them, and wrangler only binds them and applies `migrations/`. Its automatic provisioning is not used: it listed a new
binding as inherited on a version that lacked it, and every deploy failed (code 10057). The deploy waits for the apply, so something new exists before the Worker that binds it. All are `prevent_destroy`. Development uses local ones.

One bucket for every church. A church's country is recorded, so that data could be kept in a region later (R2's jurisdictions guarantee it, a location hint does not); that waits for a real need.

Backups are `just backup` (BACKUP.md): R2 has no versioning of its own.

## Promote a personal space to a church

**Decided, not built.** A person makes a church from their Personal space, and becomes its first admin.

- They choose which setlists to copy into its first team. The songs of those are copied into its library, with their source PDFs and where they came from. Copying the whole library is a choice, off at first. The originals stay.
- A setlist they lead stays led by them. For each leader who is a name in words, they are asked for an email address, which is optional: with one, that person is invited, the invitation remembers which name it is for, and accepting it
  links them. Without one, the name stays as it is. No account is made for someone who has not joined, and nobody is guessed.
- This is the one exception to not copying songs between libraries. The church's own licence is the question to settle (CCLI.md).

## Also not built

- Clearing R2 of objects no row refers to, without taking one that a song's history still needs.
- 30 days to undo deleting a church or an account: CHURCHES.md and ACCOUNT.md.
- A CCLI usage report: CHURCHES.md.
