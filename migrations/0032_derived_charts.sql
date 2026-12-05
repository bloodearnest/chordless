-- What a chart in a library is, where it came from, and what the lead sheet says of it (docs/DERIVED_CHARTS.md, "What is stored").
-- Four columns, NULL for every song there is: no song has these recorded in D1 yet. Written with the song's next write.
--
-- import_source: where the chart came from, as a device's `importSource` says it: 'songselect' (SongSelect's own chart),
--   'songselect-lead-sheet' (the chart made from its lead sheet), 'file', 'paste', 'manual', 'share'. Never how it arrived, and
--   never '' (rule 3); a chart whose origin is not known is NULL.
-- has_score: the chart's bundle has a lead sheet (MusicXML), so it can offer the lead sheet and iReal views. The Worker sets it from the
--   bundle on every write, so it cannot disagree with it; NULL until the song is next written. Lists read it for their icons.
-- generator: the version of the generator that made this chart's ChordPro from a lead sheet; NULL for a chart a person made or imported.
--   A generated chart is made again, in place, when it is higher than this.
-- detection: what the difference detector found between this chart and the chart made from the same lead sheet, to say which
--   views each section can have without running it again (`{"detector": 1, ...}`). Only read with the row, never filtered or joined
--   by, so a JSON document (rule 6); the Worker checks it is an object of a sensible size.
-- Additive: four columns with no default, which the Worker running before this ignores.
ALTER TABLE library_songs ADD COLUMN import_source TEXT CHECK (import_source IS NULL OR import_source <> '');
ALTER TABLE library_songs ADD COLUMN has_score INTEGER CHECK (has_score IS NULL OR has_score IN (0, 1));
ALTER TABLE library_songs ADD COLUMN generator INTEGER CHECK (generator IS NULL OR generator >= 1);
ALTER TABLE library_songs ADD COLUMN detection TEXT CHECK (detection IS NULL OR (json_valid(detection) AND json_type(detection) = 'object'));
