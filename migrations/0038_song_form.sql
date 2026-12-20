-- form: a song's form (docs/RECONCILE.md, "Storage and sync"): the sections it has, each with a lasting id, which part of the chart and
--   of the lead sheet each is, how sure each binding is, the order it is sung in, and what a person has decided of them. Worked out from
--   the song's chart and lead sheet and kept with the row, not in the bundle (a bundle is a pristine copy of what was imported and
--   parsed; the form may be worked out again, or changed by a person). Only read with the row, never filtered or joined by, so a JSON
--   document (rule 6), as detection is; the Worker checks it is an object of a sensible size. NULL until it is first worked out.
-- Additive: a column with no default, which the Worker running before this ignores.
ALTER TABLE library_songs ADD COLUMN form TEXT CHECK (form IS NULL OR (json_valid(form) AND json_type(form) = 'object'));
