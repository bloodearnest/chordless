-- A song's alternatives are its versions, and the columns of them said "variant" (docs/SONG_VERSIONS.md).
-- Renamed in place: no row is written, and the trigger, keys and indexes of the table stay as they are.
-- The Worker before this one takes the columns by either name, so it runs on the table before and after.
ALTER TABLE library_songs RENAME COLUMN variant_of TO version_of;
ALTER TABLE library_songs RENAME COLUMN variant_label TO version_label;
