-- unknown: what a newer app says of a setlist or of a song's details that the Worker has no column for (docs/FORWARD_COMPATIBILITY.md): a JSON
--   object of the fields by name, kept as they came and given back with the rest. Never read, filtered or joined by, so a JSON document
--   (rule 6); the Worker checks it is an object of a sensible size. A field that gets a column of its own is read from there. NULL where there
--   is nothing, which is every row there is today.
-- Additive: columns with no default, which the Worker running before this ignores. The Worker that writes them is a later deploy, as a deploy
--   puts the Worker out before it migrates.
ALTER TABLE setlists ADD COLUMN unknown TEXT CHECK (unknown IS NULL OR (json_valid(unknown) AND json_type(unknown) = 'object'));
ALTER TABLE library_songs ADD COLUMN unknown TEXT CHECK (unknown IS NULL OR (json_valid(unknown) AND json_type(unknown) = 'object'));
