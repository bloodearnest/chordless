/**
 * A church's activity feed (docs/LIBRARY_HISTORY.md, slice 3): what changed in its library, and who joined, was invited, left or was removed, by whom, newest first. Every member of the church
 * reads it, a reader too (restoring is the admin's, in the song's History). It is made of the `activity` rows of the church's library:
 * the rows of one import, which share a batch, are one item, and the baselines (the chart before a first change) are not shown.
 *
 *   GET /api/v2/churches/<church>/activity?limit&before&kinds&person&song   the items, newest first
 *   GET /api/v2/churches/<church>/activity/new                              how many items are new to this person, not their own
 *   GET /api/v2/churches/<church>/activity/batch/<batch>                    the songs of one import
 *   POST /api/v2/churches/<church>/activity/seen {entry}                    the person has been shown the feed as far as this entry
 *   GET|PUT /api/v2/churches/<church>/activity/digest {enabled}              the daily email of what changed: an admin's, and only theirs to turn on
 *
 * How far a person has read is kept with their membership (`church_members.activity_seen_id`), so it is the same on every device, and it
 * only moves forward.
 */
import { activitySummaryNow, activityWordNow, activityWords } from '../../src/js/old-names.ts'
import type { ChurchRequest } from './church-api.ts'
import { activitySearch, digestSetting, seenEntry } from './church-contract.ts'
import { jsonResponse, Refusal } from './http.ts'
import { readBody, readQuery } from './request.ts'
import { listOf, query, sql } from './sql.ts'

const DEFAULT_LIMIT = 30
const MAX_LIMIT = 100
/** The most songs one import opens to. */
const MAX_BATCH_SONGS = 500

interface Row {
  id: string
  kind: string
  at: string
  songUuid: string | null
  songId: string | null
  title: string | null
  deletedAt: string | null
  batch: string | null
  count: number
  summary: string
  actorId: string | null
  actorName: string | null
  subjectId: string | null
  subjectName: string | null
}

/** One item of the feed per batch (its newest row), and every row that is not in one; baselines are never shown */
const ITEMS = sql`a.kind <> 'baseline' AND (a.batch_id IS NULL OR a.activity_id = (
  SELECT max(b.activity_id) FROM activity b WHERE b.library_id = a.library_id AND b.batch_id = a.batch_id))`

function item(row: Row, me: string, admin: boolean) {
  const summary = activitySummaryNow(JSON.parse(row.summary) as Record<string, unknown>)
  // (the address an invitation was for is an admin's to see, as the invitations list is; everyone sees the names of people)
  if (!admin) delete summary.email
  return {
    id: row.id,
    kind: activityWordNow(row.kind),
    at: row.at,
    summary,
    batch: row.batch,
    // (how many songs the import had: 1 for an entry that is not part of one)
    count: row.count,
    song: row.songUuid
      ? {
          uuid: row.songUuid,
          songId: row.songId,
          title: row.title,
          deleted: row.deletedAt !== null,
        }
      : null,
    actor: row.actorId === null ? null : { name: row.actorName, me: row.actorId === me },
    // (the person a change to the church's people was about, once they are gone: none)
    subject: row.subjectId === null ? null : { name: row.subjectName, me: row.subjectId === me },
  }
}

export async function churchActivity(
  { request, db, identity, params: { churchId: church, batchId: batch } }: ChurchRequest,
  sub: 'feed' | 'batch' | 'seen' | 'new' | 'digest'
) {
  const library = await query(
    db,
    sql`SELECT l.library_id AS id, m.activity_seen_id AS seen, m.role, m.activity_digest AS digest FROM libraries l JOIN churches c ON c.church_id = l.church_id
        JOIN church_members m ON m.church_id = l.church_id
        WHERE l.church_id = ${church} AND c.ended_at IS NULL AND m.account_id = ${identity.sub}`
  ).first<{ id: string; seen: string | null; role: string; digest: number }>()
  if (!library) throw new Refusal(404, 'No such church')

  if (batch) {
    const { results } = await query(
      db,
      sql`SELECT a.song_uuid AS uuid, s.song_id AS songId, s.title FROM activity a
          LEFT JOIN library_songs s ON s.library_id = a.library_id AND s.song_uuid = a.song_uuid
          WHERE a.library_id = ${library.id} AND a.batch_id = ${batch} AND a.song_uuid IS NOT NULL ORDER BY s.title, a.activity_id LIMIT ${MAX_BATCH_SONGS}`
    ).all<{ uuid: string; songId: string | null; title: string | null }>()
    return jsonResponse({ songs: results })
  }

  if (sub === 'digest') {
    const admin = library.role === 'admin'
    if (request.method === 'GET')
      return jsonResponse({ enabled: library.digest === 1, mayEnable: admin })
    if (!admin) throw new Refusal(403, 'Only an admin can ask for the daily email')
    const { enabled } = await readBody(request, digestSetting)
    // (turned on, it starts from the newest entry, so the first email is of what comes after; asked for again, it keeps its place)
    await query(
      db,
      sql`UPDATE church_members SET activity_digest = ${enabled ? 1 : 0},
          activity_digest_id = CASE WHEN ${enabled ? 1 : 0} = 1 AND activity_digest = 0
            THEN (SELECT max(activity_id) FROM activity WHERE library_id = ${library.id}) ELSE activity_digest_id END
          WHERE church_id = ${church} AND account_id = ${identity.sub} AND role = 'admin'`
    ).run()
    return jsonResponse({ enabled, mayEnable: true })
  }

  if (sub === 'seen') {
    const { entry } = await readBody(request, seenEntry)
    const known = await query(
      db,
      sql`SELECT 1 AS found
      FROM activity
      WHERE activity_id = ${entry} AND (library_id = ${library.id} OR church_id = ${church})`
    ).first()
    if (!known) throw new Refusal(404, 'No such entry')
    // (only forward: a device that looks later at less must not move it back)
    await query(
      db,
      sql`UPDATE church_members SET activity_seen_id = ${entry}
      WHERE church_id = ${church} AND account_id = ${identity.sub} AND (activity_seen_id IS NULL OR activity_seen_id < ${entry})`
    ).run()
    return jsonResponse({ seen: entry > (library.seen ?? '') ? entry : library.seen })
  }

  if (sub === 'new') {
    const since = library.seen
    const counted = await query(
      db,
      sql`SELECT count(*) AS n FROM activity a WHERE (a.library_id = ${library.id} OR a.church_id = ${church}) AND ${ITEMS}
          AND (${since} IS NULL OR a.activity_id > ${since}) AND (a.actor_account_id IS NULL OR a.actor_account_id <> ${identity.sub})`
    ).first<{ n: number }>()
    return jsonResponse({ count: (counted as { n: number }).n })
  }

  const { limit: asked, before, kinds = [], person, song } = readQuery(request, activitySearch)
  const limit = Math.floor(Math.min(Math.max(Number(asked) || DEFAULT_LIMIT, 1), MAX_LIMIT))
  let where = sql`(a.library_id = ${library.id} OR a.church_id = ${church}) AND ${ITEMS}`
  if (before) where = sql`${where} AND a.activity_id < ${before}`
  if (kinds.length) where = sql`${where} AND a.kind IN (${listOf(kinds.flatMap(activityWords))})`
  if (person) where = sql`${where} AND a.actor_account_id = ${person}`
  // A literal substring can exceed the 50-byte LIKE pattern limit in the Cloudflare D1 database.
  if (song) where = sql`${where} AND instr(lower(s.title), lower(${song})) > 0`
  const { results } = await query(
    db,
    sql`SELECT a.activity_id AS id, a.kind, a.at, a.song_uuid AS songUuid, s.song_id AS songId, s.title,
        s.deleted_at AS deletedAt, a.batch_id AS batch, a.summary, a.actor_account_id AS actorId, p.name AS actorName,
        a.subject_account_id AS subjectId, sp.name AS subjectName,
        CASE WHEN a.batch_id IS NULL THEN 1 ELSE (SELECT count(*) FROM activity b WHERE b.library_id = a.library_id AND b.batch_id = a.batch_id) END AS count
        FROM activity a
        LEFT JOIN library_songs s ON s.library_id = a.library_id AND s.song_uuid = a.song_uuid
        LEFT JOIN accounts p ON p.account_id = a.actor_account_id
        LEFT JOIN accounts sp ON sp.account_id = a.subject_account_id
        WHERE ${where} ORDER BY a.activity_id DESC LIMIT ${limit + 1}`
  ).all<Row>()
  return jsonResponse({
    items: results.slice(0, limit).map(row => item(row, identity.sub, library.role === 'admin')),
    more: results.length > limit,
    // (how far this person had read when they asked: what is newer than it is new to them)
    seen: library.seen,
  })
}
