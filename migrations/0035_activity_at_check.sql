-- Put right the `at` check of `activity` (0034). D1 refuses a LIKE or GLOB pattern longer than 50 bytes ("LIKE or GLOB pattern too
-- complex"), and 0034's was 94: SQLite here allows far more, so the tests passed, and every library song write failed in production,
-- because its history entry is in the same batch. The check is now that SQLite can read `at` as a date and write it back as it
-- is: `strftime('%Y-%m-%dT%H:%M:%fZ', at) IS at`. That is exactly what the Worker writes (`toISOString()`), it refuses a month 13
-- or a 30 February, and it needs no pattern. (`IS`, not `=`: a value SQLite cannot read gives NULL, and a CHECK passes on NULL.)
-- This is a rebuild, as 0011 was (docs/SCHEMA_RULES.md): a CHECK can only be changed by making the table again. Nothing refers to
-- `activity`, and no row can be in it (the check failed every insert), but they are copied all the same. Written to fail rather
-- than lose a row: a row that breaks the new check stops the migration.
CREATE TABLE activity_v2 (
  activity_id TEXT PRIMARY KEY CHECK (activity_id <> ''),
  library_id TEXT REFERENCES libraries (library_id) ON DELETE CASCADE,
  church_id TEXT REFERENCES churches (church_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind <> ''),
  actor_account_id TEXT REFERENCES accounts (account_id) ON DELETE SET NULL,
  subject_account_id TEXT REFERENCES accounts (account_id) ON DELETE SET NULL,
  at TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', at) IS at),
  song_uuid TEXT CHECK (song_uuid IS NULL OR song_uuid <> ''),
  version INTEGER CHECK (version IS NULL OR version >= 1),
  content_hash TEXT CHECK (content_hash IS NULL OR content_hash <> ''),
  batch_id TEXT CHECK (batch_id IS NULL OR batch_id <> ''),
  summary TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(summary) AND json_type(summary) = 'object'),
  CHECK ((library_id IS NULL) <> (church_id IS NULL))
) STRICT, WITHOUT ROWID;

INSERT INTO activity_v2 (activity_id, library_id, church_id, kind, actor_account_id, subject_account_id, at, song_uuid, version, content_hash, batch_id, summary)
  SELECT activity_id, library_id, church_id, kind, actor_account_id, subject_account_id, at, song_uuid, version, content_hash, batch_id, summary FROM activity;

DROP TABLE activity;
ALTER TABLE activity_v2 RENAME TO activity;

CREATE INDEX activity_feed ON activity (library_id, activity_id DESC) WHERE library_id IS NOT NULL;
CREATE INDEX activity_church ON activity (church_id, activity_id DESC) WHERE church_id IS NOT NULL;
CREATE INDEX activity_song ON activity (library_id, song_uuid, activity_id DESC) WHERE song_uuid IS NOT NULL;
CREATE INDEX activity_batch ON activity (library_id, batch_id) WHERE batch_id IS NOT NULL;
