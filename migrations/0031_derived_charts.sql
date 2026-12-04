-- What a chart in a library is, and where it came from (docs/DERIVED_CHARTS.md, "The data model"). All three are NULL for every
-- song there is: no song has an origin recorded in D1 yet (a device keeps it, as `importSource`), and none is a generated chart.
--
-- import_source: where the chart came from, as a device's `importSource` says it: 'songselect' (SongSelect's own chart),
--   'songselect-lead-sheet' (the chart made from its lead sheet), 'file', 'paste', 'manual', 'share'. Never how it arrived, and
--   never '' (rule 3); a chart whose origin is not known is NULL.
-- generator: the version of the generator that made this chart from a lead sheet; NULL for a chart a person made or imported, which
--   is nearly all of them (docs/DERIVED_CHARTS.md, decision 18). A generated chart is made again, in place, when it is higher
--   than this (decision 16). The chart it is made from is its `variant_of`; where it has none, its own bundle holds the lead sheet.
-- detection: on a chart that has a lead sheet: what the difference detector found between the chart and the one the generator makes
--   from that lead sheet (worked out when needed, not kept), to say which views each section can have and to draw the badge, without
--   running it again (`{"detector": 1, "chart": "<hash>", "sheet": "<hash>", "key": true, "sections": [...]}`). Only read with the
--   chart, never filtered or joined by, so a JSON document (rule 6); the Worker checks its shape.
-- Additive: three columns with no default, which the Worker running before this ignores.
ALTER TABLE library_songs ADD COLUMN import_source TEXT CHECK (import_source IS NULL OR import_source <> '');
ALTER TABLE library_songs ADD COLUMN generator INTEGER CHECK (generator IS NULL OR generator >= 1);
ALTER TABLE library_songs ADD COLUMN detection TEXT CHECK (detection IS NULL OR (json_valid(detection) AND json_type(detection) = 'object'));
