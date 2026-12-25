-- Songs waiting to be imported (docs/IMPORT_WIZARD.md, "Where it is kept"): what has arrived for a person, from the SongSelect
-- bookmarklet, files or pasted text, and is not in a library until they save it. It is the person's own, on any of their devices.
-- A table, not a document on the account: two tabs or devices add to it at once, and old ones are swept by date.
--
-- body: JSON, read and written whole: the title and CCLI number, which files it has (the key and SHA-256 of each), the library it
--   goes to, and what was decided so far. Never a chart: the files are in R2, under the account and import_id. The library is not a
--   foreign key, as nothing looks it up from here, and saving checks the person's role in it again.
-- version: refuses a write based on an out-of-date row, so that a lead sheet arriving in one tab is not lost to a decision made in another.
-- expires_at: moved on by each change. The daily job removes the rows that are past it, and their files.
-- Additive: nothing before this reads or writes it.
CREATE TABLE account_song_imports (
  account_id TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  import_id TEXT NOT NULL CHECK (import_id <> ''),
  body TEXT NOT NULL CHECK (json_valid(body) AND json_type(body) = 'object'),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (account_id, import_id)
) STRICT;

CREATE INDEX account_song_imports_by_expiry ON account_song_imports (expires_at);

CREATE TRIGGER account_song_imports_version BEFORE UPDATE ON account_song_imports
WHEN NEW.version <> OLD.version + 1
BEGIN
  SELECT RAISE(ABORT, 'stale_version');
END;
