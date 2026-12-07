-- How far a person has read a church's activity feed (docs/LIBRARY_HISTORY.md, slice 3): the newest entry shown to them, on any of their devices,
-- so that "N new since you last looked" is the same on a tablet and a desktop. Kept with the membership: it goes when the person leaves the
-- church, and nobody else sees it.
--
-- activity_seen_id: the newest `activity` entry the person has been shown; NULL until they first look (everything is new then). It only
--   moves forward (the Worker writes it where the stored one is older), so a device that looks later at less cannot move it back. If the
--   entry itself goes (with its library), it is set to NULL. Never ''.
-- Additive: one nullable column, which the Worker running before this ignores.
ALTER TABLE church_members ADD COLUMN activity_seen_id TEXT REFERENCES activity (activity_id) ON DELETE SET NULL;
