-- A setlist's songs with no key of their own are given the library's (docs/DATA_MODEL.md, "Setlist"), data only: no table or column
-- changes. Such an entry shows whatever key the library has now, so changing a song's key there changes setlists that are past. The app
-- copies the key when a song goes in a setlist; these went in before it always did, most of them imported.
-- The key is the one each shows today, so nothing looks different. One changed in the library since the setlist was played cannot be
-- known, and is not guessed at. An entry that has a key keeps it, and one whose song has none, or is not in the library, is left.
-- Tempo is not done here: it is in the song's bundle in R2, and no column holds it.
-- `version` goes up by one, as for any change, so each device takes the setlist at its next sync, and a device with an edit of its own
-- waiting merges the two. Only the setlists with something to fill are written, and running this again changes nothing.
UPDATE setlists SET
  songs = (
    SELECT json_group_array(json(entry)) FROM (
      SELECT CASE WHEN coalesce(json_extract(e.value, '$.key'), '') = '' AND s.song_key <> ''
        THEN json_set(e.value, '$.key', s.song_key) ELSE e.value END AS entry
      FROM json_each(setlists.songs) AS e
      LEFT JOIN library_songs AS s
        ON s.song_uuid = json_extract(e.value, '$.songUuid') AND s.library_id = (
          SELECT l.library_id FROM libraries AS l
          WHERE l.account_id = setlists.account_id
            OR l.church_id = (SELECT t.church_id FROM teams AS t WHERE t.space_id = setlists.space_id))
      ORDER BY e.key)),
  version = version + 1,
  modified_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (
  SELECT 1 FROM json_each(setlists.songs) AS e
  JOIN library_songs AS s ON s.song_uuid = json_extract(e.value, '$.songUuid') AND s.library_id = (
          SELECT l.library_id FROM libraries AS l
          WHERE l.account_id = setlists.account_id
            OR l.church_id = (SELECT t.church_id FROM teams AS t WHERE t.space_id = setlists.space_id))
  WHERE coalesce(json_extract(e.value, '$.key'), '') = '' AND s.song_key <> '');
