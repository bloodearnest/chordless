-- An invitation to a church, onto one or more of its teams (docs/CHURCH_UI.md): one code, one address, one role, and the
-- teams to put the person on when they join. It replaces `team_invites`, whose key (space_id, id) tied an invitation to a
-- single team. The teams are a JSON array of team ids in the row, not a table: nothing looks an invitation up by team, the
-- row is read whole when someone joins, and a team that has gone by then is left out by the Worker (docs/SCHEMA_RULES.md,
-- "A document, or a table"). `id` is the hash of the code, as it was. The invitation lives only until it is accepted (the join
-- deletes it) or runs out (making another deletes the ones that have), so no row is old.
-- Additive: a new table, and the invitations not yet run out are copied from `team_invites`, which is left as it is for
-- the Worker before this to keep reading until the Drive retirement drops it. The ones that had run out are deleted there.
CREATE TABLE church_invites (
  id TEXT NOT NULL PRIMARY KEY CHECK (id <> ''),
  church_id TEXT NOT NULL REFERENCES churches (church_id) ON DELETE CASCADE,
  teams TEXT NOT NULL CHECK (json_valid(teams) AND json_type(teams) = 'array' AND json_array_length(teams) > 0),
  email TEXT NOT NULL CHECK (email = lower(email)),
  role TEXT NOT NULL CHECK (role IN ('admin', 'writer', 'reader')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  emailed_at TEXT
) STRICT, WITHOUT ROWID;

CREATE INDEX church_invites_church ON church_invites (church_id);
CREATE INDEX church_invites_email ON church_invites (email, created_at);
CREATE INDEX church_invites_expires ON church_invites (expires_at);

INSERT INTO church_invites (id, church_id, teams, email, role, created_by, created_at, expires_at, emailed_at)
  SELECT i.id, t.church_id, json_array(i.space_id), i.email, i.role, i.created_by, i.created_at, i.expires_at, i.emailed_at
  FROM team_invites i
  JOIN teams t ON t.space_id = i.space_id
  WHERE t.church_id IS NOT NULL AND i.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now');

DELETE FROM team_invites WHERE expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
