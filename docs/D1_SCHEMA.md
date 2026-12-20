# The D1 schema: the proposed final shape

![The D1 schema](D1_SCHEMA.svg)

The schema **as it is after `0011_schema_cleanup.sql`**, with every column, foreign key, `CHECK` and index, generated from
the migrated database: [D1_SCHEMA_0011.svg](D1_SCHEMA_0011.svg). The picture above is where it is going.
The schema **as it is after `0019_setlists_by_owner.sql`**, generated the same way (23 tables, every column, foreign key with its `ON DELETE` rule, and index; the `CHECK`s are counted, not drawn): [D1_SCHEMA_0019.svg](D1_SCHEMA_0019.svg). After `0020_setlist_leader_name.sql` (a personal setlist's leader in words, `setlists.leader_name`, drawn in orange): [D1_SCHEMA_0020.svg](D1_SCHEMA_0020.svg). After `0027_email_imports.sql` (a setlist read from a forwarded email, held by the address it came from until it is made or a week has passed, `email_imports`, in orange): [D1_SCHEMA_0027.svg](D1_SCHEMA_0027.svg). After `0028_team_colour.sql` (the colour a church admin chose for a team's setlists' tags, `teams.colour`, in orange): [D1_SCHEMA_0028.svg](D1_SCHEMA_0028.svg). After `0029_church_invites.sql` (an invitation to a church, onto one or more of its teams, the teams a JSON array in the row: `church_invites`, in orange): [D1_SCHEMA_0029.svg](D1_SCHEMA_0029.svg). After `0032_derived_charts.sql` (where a chart came from, whether it has a lead sheet, the generator that made it, and what the difference detector found: `library_songs.import_source`, `has_score`, `generator` and `detection`, in orange; `DERIVED_CHARTS.md`): [D1_SCHEMA_0032.svg](D1_SCHEMA_0032.svg). After `0031_drop_drive.sql` (what only Drive used, and the first-generation team tables, are gone, named in the heading; `teams` loses its Drive columns): [D1_SCHEMA_0031.svg](D1_SCHEMA_0031.svg).
Migration `0033_deleted_library_songs.sql` adds the nullable deletion timestamp to `library_songs` in the Cloudflare D1 database. [Schema after 0033](D1_SCHEMA_0033.svg).
Migration `0034_activity.sql` adds the library's history, one row for each change to a library's songs, and later to a church's people: `activity`, in orange (`LIBRARY_HISTORY.md`). [Schema after 0034](D1_SCHEMA_0034.svg).
Migration `0036_activity_seen.sql` adds how far a person has read a church's activity feed, on any of their devices: `church_members.activity_seen_id`, in orange (`LIBRARY_HISTORY.md`). [Schema after 0036](D1_SCHEMA_0036.svg).
Migration `0037_activity_digest.sql` adds the daily email of library activity for an admin who asked for it: `church_members.activity_digest` and `activity_digest_id`, in orange (`LIBRARY_HISTORY.md`). [Schema after 0037](D1_SCHEMA_0037.svg).
Migration `0038_song_form.sql` adds a song's form, the sections it has, which parts of its chart and lead sheet each is, and the order sung, as a JSON document on the song's row: `library_songs.form`, in orange (`RECONCILE.md`, "Storage and sync"). [Schema after 0038](D1_SCHEMA_0038.svg).

Grey tables exist today (`migrations/0001` to `0010`); the colours are the phase that adds each one (the CCLI usage report, phase 2, needs no table of its own)
([CENTRAL_STORAGE.md](CENTRAL_STORAGE.md), [D1_PHASE1_PLAN.md](D1_PHASE1_PLAN.md)). The foreign keys, `CHECK`s and
indexes are in the pictures below and in `migrations/`.

Choices worth reviewing:

- **One table per kind of record**, each with a `space_id`: `space_songs` (the index, no chords or lyrics),
  `space_setlists`, `space_setlist_songs` (a setlist's entries as rows), `space_people` and `space_pad_sets`.
  Real columns mean D1 can be queried (the CCLI usage report is a join) and foreign keys can be used.
- **No change feed and no tombstones.** A space's data is read whole, in one query per table
  (D1_PHASE1_PLAN.md, "Space data and its sync"), so a deleted row is just absent. `version` is only there so a
  write based on an out-of-date row is refused (409); `modified_at` is for people, the ETag and reports.
- **ULIDs for all new ids**; existing uuids stay as they are. The primary keys lead with `space_id`, so rows
  cluster by space either way.
- **`space_id` is a team's or a personal space's.** A polymorphic key, which SQLite does not enforce; the
  Worker checks the space exists and who may write it. The alternative is one `spaces` table with a kind, and
  `teams` as its detail: cleaner, but it moves the register, which outlives its teams on purpose.
- **Setlist ids are unique across spaces** (`space_setlists.setlist_id`), which the app's lookup relies on.
- **`space_setlist_songs` carries `title` and `ccli`** copied from the song, so a setlist is readable on a
  device that does not have the song (decided in CENTRAL_STORAGE.md).
- **Preferences are per key** (`account_prefs`) so two devices changing different settings do not
  overwrite each other; hardware settings hang off `account_devices`. **Overlays are per setlist**
  (`account_overlays`, one document an account owns, from 0024), and only the owning account can read or write it, in a Team too.
- **`teams.root_ref` and `team_refs` stay**, for the Drive folder that still holds songs and pads. The
  proposed `teams.storage` is only for the move and is not in the final shape.

## As built in 0012 (step 1)

`migrations/0012_space_data.sql` follows the picture above with these differences: the column is `song_key`, not `key`
(`KEY` is an SQL word); `space_setlist_songs` also has `extra`, the rest of an entry kept as it came; `space_people`
has `team_member`; `space_songs` has `variant_label` (a version list shows it); the JSON columns are `CHECK`ed to be
the kind of JSON they hold; there is no `space_seq` (no change feed). `teams` gains `storage` (`'drive'` or `'d1'`), which
exists only for the move. `0013_space_data_versions.sql` adds a trigger to each of the four tables that refuses an update
whose `version` is not the old one plus one (`stale_version`): that is how a write made from an out-of-date record is refused.
