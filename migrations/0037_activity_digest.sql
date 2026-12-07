-- The daily email of a church's library activity, for an admin who asks for it (docs/LIBRARY_HISTORY.md, slice 4). Per admin, per church,
-- so it is kept with the membership: it goes when the person leaves the church. Only an admin can turn it on; nothing is sent to anyone
-- who has not.
--
-- activity_digest: 1 where the person has asked for the daily email, 0 where they have not (the default: opt-in).
-- activity_digest_id: the newest `activity` entry the last email covered, or, when the person turned it on, the newest entry then, so the
--   first email is of what came after. The next email is of the entries after it, and it moves only once an email has been handed over,
--   so one that failed is sent again the next day. NULL where there was no entry yet, and if the entry goes (with its library).
-- Additive: two columns and an index, which the Worker running before this ignores.
ALTER TABLE church_members ADD COLUMN activity_digest INTEGER NOT NULL DEFAULT 0 CHECK (activity_digest IN (0, 1));
ALTER TABLE church_members ADD COLUMN activity_digest_id TEXT REFERENCES activity (activity_id) ON DELETE SET NULL;
-- The daily run finds those who asked, and there are few.
CREATE INDEX church_members_digest ON church_members (church_id) WHERE activity_digest = 1;
