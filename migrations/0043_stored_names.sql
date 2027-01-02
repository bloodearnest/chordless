-- What was stored before January 2027 gets the names of now (docs/DATA_MODEL.md, "Names"): a setlist's and a person's "annotations" (and
-- "notes", as they were before that) are "cues", and a "variant" in the history of a library is a "version".
--  * The Worker has answered all of this by the names of now since API v2, so what a device is given is the same before and after. So a row
--    keeps its version, and no device has anything to take again or to reconcile: the two triggers that want a version with every write are
--    taken away for it and put back as they were. (A migration is one transaction: no other write comes between.)
--  * A name is matched as JSON text, with its quotes and colon: in what somebody wrote, a quote has a backslash before it, so their words are
--    never touched. The order of the fields stays, and every other byte.
--  * A row that has a thing by both names is left as it is rather than guessed at: the Worker reads it as it did.
DROP TRIGGER setlists_version;
UPDATE setlists SET songs = replace(songs, '"annotations":', '"cues":')
WHERE instr(songs, '"annotations":') AND NOT instr(songs, '"cues":');
CREATE TRIGGER setlists_version BEFORE UPDATE ON setlists
WHEN NEW.version <> OLD.version + 1
BEGIN
  SELECT RAISE(ABORT, 'stale_version');
END;

DROP TRIGGER account_overlays_version;
-- (an entry's own notes are text: only a state's are an object)
UPDATE account_overlays SET body = replace(replace(body, '"annotations":', '"cues":'), '"notes":{', '"cues":{')
WHERE (instr(body, '"annotations":') OR instr(body, '"notes":{')) AND NOT instr(body, '"cues":')
  AND NOT EXISTS (
    SELECT 1 FROM json_each(account_overlays.body, '$.setlists') AS each
    WHERE json_type(each.value, '$.state.annotations') IS NOT NULL AND json_type(each.value, '$.state.notes') IS NOT NULL
  );
-- (the colours of a chart are JSON kept as text, in which each quote has its backslash)
UPDATE account_overlays SET body = replace(replace(replace(body,
  '\"annotation_private\":', '\"cue_private\":'),
  '\"annotation_shared\":', '\"cue_shared\":'),
  '\"annotation_tint\":', '\"cue_tint\":')
WHERE instr(body, '\"annotation_') AND NOT instr(body, '\"cue_');
CREATE TRIGGER account_overlays_version BEFORE UPDATE ON account_overlays
WHEN NEW.version <> OLD.version + 1
BEGIN
  SELECT RAISE(ABORT, 'stale_version');
END;

UPDATE activity SET kind = 'version' WHERE kind = 'variant';
UPDATE activity SET summary = json_set(summary, '$.fields', json((
  SELECT json_group_array(CASE field WHEN 'variant' THEN 'version' ELSE field END)
  FROM (SELECT value AS field FROM json_each(activity.summary, '$.fields') ORDER BY key)
)))
WHERE json_type(summary, '$.fields') = 'array'
  AND EXISTS (SELECT 1 FROM json_each(activity.summary, '$.fields') WHERE value = 'variant');
