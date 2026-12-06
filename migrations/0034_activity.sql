-- The library's history: one row for every change to a library's songs (docs/LIBRARY_HISTORY.md, "The model").
-- Written by the Worker in the same batch as the write it records, so no path skips it. Additive: a new table, nothing else changes.
--
-- activity_id: a ULID, so the primary key is also the order in time (newest first is `ORDER BY activity_id DESC`).
-- library_id: the library a song entry is in (a church's or a person's); NULL for an entry that is about the church itself.
-- church_id: the church an entry about the church itself is in (invite, remove); NULL for a song entry, whose church is its
--   library's. Exactly one of library_id and church_id is set. The log goes with the library or the church.
-- kind: what happened ('import', 'edit', 'revert', 'variant', 'rename', 'default', 'merge', 'delete', 'restore', 'pdf', 'regenerate',
--   and later 'invite', 'remove'). Not a CHECK on the list, so a new kind is no table rebuild; the Worker checks it. Never ''.
-- actor_account_id: who did it; NULL once the account is deleted (the feed says "a former member"), never '' (rule 3).
-- at: when it happened, a full timestamp set by the Worker, never by a device: ISO 8601 UTC with milliseconds ('2026-12-05T23:14:09.123Z').
--   The ULID orders entries; it is not the time.
-- subject_account_id: the person an entry is about (who was invited or removed, later); NULL for a song entry, and once their account is
--   deleted (never ''). Kept in a column and not in `summary`, so it can be joined and erased.
-- song_uuid: the song, or NULL for a kind that is not about a song (invite, remove). Not a foreign key: the entry outlives the row
--   of a song deleted for good (a delete and its restore are both in the log).
-- version: the song's `version` after the write, or NULL.
-- content_hash: the hash of the chart text the song was left with (the text is in R2 by this hash), or NULL.
-- batch_id: a ULID shared by what one import or action did together, or NULL.
-- summary: a small JSON object for the feed: counts and section names, never lyrics. Only read with the row, so a JSON document (rule 6).
CREATE TABLE activity (
  activity_id TEXT PRIMARY KEY CHECK (activity_id <> ''),
  library_id TEXT REFERENCES libraries (library_id) ON DELETE CASCADE,
  church_id TEXT REFERENCES churches (church_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind <> ''),
  actor_account_id TEXT REFERENCES accounts (account_id) ON DELETE SET NULL,
  subject_account_id TEXT REFERENCES accounts (account_id) ON DELETE SET NULL,
  at TEXT NOT NULL CHECK (at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
  song_uuid TEXT CHECK (song_uuid IS NULL OR song_uuid <> ''),
  version INTEGER CHECK (version IS NULL OR version >= 1),
  content_hash TEXT CHECK (content_hash IS NULL OR content_hash <> ''),
  batch_id TEXT CHECK (batch_id IS NULL OR batch_id <> ''),
  summary TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(summary) AND json_type(summary) = 'object'),
  CHECK ((library_id IS NULL) <> (church_id IS NULL))
) STRICT, WITHOUT ROWID;

-- The feed: a library's entries, newest first, a church's own entries, and one batch's entries.
CREATE INDEX activity_feed ON activity (library_id, activity_id DESC) WHERE library_id IS NOT NULL;
CREATE INDEX activity_church ON activity (church_id, activity_id DESC) WHERE church_id IS NOT NULL;
CREATE INDEX activity_song ON activity (library_id, song_uuid, activity_id DESC) WHERE song_uuid IS NOT NULL;
CREATE INDEX activity_batch ON activity (library_id, batch_id) WHERE batch_id IS NOT NULL;
