-- The colour a team's setlists are tagged with on the home page, chosen by a church admin and the same on every device
-- (docs/CHURCH_UI.md, "The home page"). NULL until one is chosen: each device then takes the next colour of its palette.
-- Its format (#rrggbb, lower case) is the Worker's to check, not a CHECK (docs/SCHEMA_RULES.md, rule 6); the CHECK says only
-- that it is a value or absent, never '' (rule 3).
-- Additive: a column with no default, which the Worker running before this ignores.
ALTER TABLE teams ADD COLUMN colour TEXT CHECK (colour IS NULL OR colour <> '');
