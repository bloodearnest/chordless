-- Gives each church team that has no colour one (docs/CHURCH_UI.md, "The home page"), data only: no table or column changes.
-- 0028 added `teams.colour` empty, and from then on the Worker gives a new team the palette's next colour; the teams made before
-- that had none, and each device chose for them in the order its own spaces were made, so a team could be a different colour on
-- two devices. They are numbered here by when they were made (then by id) within their church, and take the palette in turn,
-- as `nextTeamColour` does: blue, orange, green, purple, rose, ochre, teal, slate, round again. The palette is
-- `TEAM_COLOURS` in src/js/colour.ts (tests/team-colour-backfill.node.test.ts fails if the two differ).
-- Only teams with no colour are touched, so one an admin chose is kept; archived teams are given one, for when they come back.
-- A team of no church (a Drive team not yet moved into one) has no church to be numbered in, and keeps none: the device's
-- fallback still names it.
WITH numbered AS (
  SELECT space_id,
         (ROW_NUMBER() OVER (PARTITION BY church_id ORDER BY created_at, space_id) - 1) % 8 AS n
    FROM teams
   WHERE church_id IS NOT NULL
)
UPDATE teams
   SET colour = (
     SELECT CASE numbered.n
              WHEN 0 THEN '#2477ad'
              WHEN 1 THEN '#d0661f'
              WHEN 2 THEN '#2f8f5b'
              WHEN 3 THEN '#8a4bb0'
              WHEN 4 THEN '#c2395f'
              WHEN 5 THEN '#8a7410'
              WHEN 6 THEN '#1f8f9a'
              ELSE '#6b7280'
            END
       FROM numbered
      WHERE numbered.space_id = teams.space_id
   )
 WHERE colour IS NULL AND church_id IS NOT NULL;
