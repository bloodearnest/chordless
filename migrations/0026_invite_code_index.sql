-- An invite is found by its code alone, not only with its team: a short code typed on a device whose mail app opens links
-- somewhere else (an installed app on iOS) has no team with it. `id` is the hash of the code, so this is the index to
-- find it by. Unique: two live invites never share a code (the Worker makes another code when a new one collides).
-- Additive: the Worker before this keeps finding invites by (space_id, id), as the primary key does.
CREATE UNIQUE INDEX team_invites_by_code ON team_invites (id);
