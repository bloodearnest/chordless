# The D1 schema

![The schema of the Cloudflare D1 database](D1_SCHEMA_0041.svg)

Every table as the migrations leave it, drawn from them (SCHEMA_RULES.md, "The diagram"), with what the newest change added in orange. The migrations are what counts; earlier pictures are in the git history.

| Table | What it holds |
|---|---|
| `accounts`, `account_identities`, `account_emails`, `sessions`, `login_codes` | who someone is and how they signed in (ACCOUNT.md) |
| `churches`, `church_members`, `church_invites` | a church, its people and their roles, and who is invited (CHURCHES.md) |
| `teams`, `followed_teams` | a church's teams, and who is on each |
| `libraries`, `library_songs` | a church's or an account's songs, without their charts (CENTRAL_STORAGE.md) |
| `setlists` | a team's or an account's setlists, with their songs |
| `account_overlays` | what a person keeps for themselves (PERSONAL_LAYER.md) |
| `shares` | which setlists a link may read, and until when (SHARING.md) |
| `activity` | the history of a library and a church's people (LIBRARY_HISTORY.md) |
| `email_imports` | a setlist read from a forwarded email, with the ChordPro of its charts, for a week (EMAIL_IMPORT.md) |
| `account_song_imports` | songs waiting to be imported, for 30 days (IMPORT_WIZARD.md; not used yet) |

## Choices that are not obvious

- **A setlist belongs to a team or an account, exactly one**, and so does a library to a church or an account. Two nullable foreign keys and a `CHECK`, so the database keeps the rule.
- **A setlist's songs are a JSON document** on its row (`setlists.songs`), not a table: a setlist is read and written whole. An entry carries its song's title and CCLI number, so that a device without the song can still show it.
- **`version` refuses a stale write.** A trigger on each table that has one refuses an update that is not the old version plus one, so no code path can forget (SYNC_ARCHITECTURE.md, "The rules it is built on").
- **`setlists.leader_id` is `RESTRICT`**, so an account that leads a setlist cannot be deleted without deciding what the setlist says instead (ACCOUNT.md, "Deleting an account").
- **`teams.space_id` is a team's id.** The name is from before churches. Renaming it means rebuilding the tables that point at it (TODO, "schema").
- **`teams.owner_account_id`, `owner_email` and `ccli_licence`** are from before churches too: who made the team, and a licence number that is now the church's.
