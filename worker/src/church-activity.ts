/**
 * A church's activity feed (docs/LIBRARY_HISTORY.md, slice 3): what changed in its library, and who joined, was invited, left or was removed, by whom, newest first. Every member of the church
 * reads it, a reader too (restoring is the admin's, in the song's History). It is made of the `activity` rows of the church's library:
 * the rows of one import, which share a batch, are one item, and the baselines (the chart before a first change) are not shown.
 *
 *   GET /api/churches/<church>/activity?limit&before&kinds&person&song   the items, newest first
 *   GET /api/churches/<church>/activity/new                              how many items are new to this person, not their own
 *   GET /api/churches/<church>/activity/batch/<batch>                    the songs of one import
 *   POST /api/churches/<church>/activity/seen {entry}                    the person has been shown the feed as far as this entry
 *   GET|PUT /api/churches/<church>/activity/digest {enabled}              the daily email of what changed: an admin's, and only theirs to turn on
 *
 * How far a person has read is kept with their membership (`church_members.activity_seen_id`), so it is the same on every device, and it
 * only moves forward.
 */
import type { D1Db } from './d1.ts'
import type { Env } from './env.ts'
import { jsonResponse, privateResponse, Refusal, readJson, refusing } from './http.ts'
import { authenticate, SESSION_PROVIDER, sessionProvider } from './identity.ts'
import { ACTIVITY_KINDS } from './library-activity.ts'

const PATH =
  /^\/api\/churches\/([A-Za-z0-9_-]{1,64})\/activity(?:\/(new|seen|digest)|\/batch\/([0-9A-HJKMNP-TV-Z]{26}))?$/
const ENTRY_ID = /^[0-9A-HJKMNP-TV-Z]{26}$/
const DEFAULT_LIMIT = 30
const MAX_LIMIT = 100
/** The most songs one import opens to (D1 refuses a `LIKE` pattern over 50 bytes, so a song search is short too) */
const MAX_BATCH_SONGS = 500
const MAX_SONG_SEARCH = 40

export const isChurchActivityPath = (path: string) => PATH.test(path)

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
const ITEMS = `a.kind <> 'baseline' AND (a.batch_id IS NULL OR a.activity_id = (
  SELECT max(b.activity_id) FROM activity b WHERE b.library_id = a.library_id AND b.batch_id = a.batch_id))`

function item(row: Row, me: string, admin: boolean) {
  const summary = JSON.parse(row.summary) as Record<string, unknown>
  // (the address an invitation was for is an admin's to see, as the invitations list is; everyone sees the names of people)
  if (!admin) delete summary.email
  return {
    id: row.id,
    kind: row.kind,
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

export function handleChurchActivity(request: Request, env: Env): Promise<Response> {
  const answer = refusing(async () => {
    const url = new URL(request.url)
    // (the router matched the path before this was called)
    const match = PATH.exec(url.pathname) as RegExpExecArray
    const [, church, sub, batch] = match
    const allowed = sub === 'seen' ? ['POST'] : sub === 'digest' ? ['GET', 'PUT'] : ['GET']
    if (!allowed.includes(request.method)) throw new Refusal(405, 'Method not allowed')
    if (!env.DB) throw new Refusal(503, 'The activity is not available')
    const identity = await authenticate(request, [sessionProvider(env)])
    if (!identity || identity.provider !== SESSION_PROVIDER) throw new Refusal(401, 'Sign in first')
    const db: D1Db = env.DB
    const library = await db
      .prepare(`SELECT l.library_id AS id, m.activity_seen_id AS seen, m.role, m.activity_digest AS digest FROM libraries l JOIN churches c ON c.church_id = l.church_id
        JOIN church_members m ON m.church_id = l.church_id
        WHERE l.church_id = ? AND c.ended_at IS NULL AND m.account_id = ?`)
      .bind(church, identity.sub)
      .first<{ id: string; seen: string | null; role: string; digest: number }>()
    if (!library) throw new Refusal(404, 'No such church')
    const params = url.searchParams

    if (batch) {
      const { results } = await db
        .prepare(`SELECT a.song_uuid AS uuid, s.song_id AS songId, s.title FROM activity a
          LEFT JOIN library_songs s ON s.library_id = a.library_id AND s.song_uuid = a.song_uuid
          WHERE a.library_id = ? AND a.batch_id = ? AND a.song_uuid IS NOT NULL ORDER BY s.title, a.activity_id LIMIT ${MAX_BATCH_SONGS}`)
        .bind(library.id, batch)
        .all<{ uuid: string; songId: string | null; title: string | null }>()
      return jsonResponse({ songs: results })
    }

    if (sub === 'digest') {
      const admin = library.role === 'admin'
      if (request.method === 'GET')
        return jsonResponse({ enabled: library.digest === 1, mayEnable: admin })
      if (!admin) throw new Refusal(403, 'Only an admin can ask for the daily email')
      const { enabled } = await readJson(request)
      if (typeof enabled !== 'boolean') throw new Refusal(400, 'Invalid setting')
      // (turned on, it starts from the newest entry, so the first email is of what comes after; asked for again, it keeps its place)
      await db
        .prepare(`UPDATE church_members SET activity_digest = ?,
          activity_digest_id = CASE WHEN ? = 1 AND activity_digest = 0
            THEN (SELECT max(activity_id) FROM activity WHERE library_id = ?) ELSE activity_digest_id END
          WHERE church_id = ? AND account_id = ? AND role = 'admin'`)
        .bind(enabled ? 1 : 0, enabled ? 1 : 0, library.id, church, identity.sub)
        .run()
      return jsonResponse({ enabled, mayEnable: true })
    }

    if (sub === 'seen') {
      const { entry } = await readJson(request)
      if (typeof entry !== 'string' || !ENTRY_ID.test(entry))
        throw new Refusal(400, 'Invalid entry')
      const known = await db
        .prepare(
          'SELECT 1 AS found FROM activity WHERE activity_id = ? AND (library_id = ? OR church_id = ?)'
        )
        .bind(entry, library.id, church)
        .first()
      if (!known) throw new Refusal(404, 'No such entry')
      // (only forward: a device that looks later at less must not move it back)
      await db
        .prepare(
          'UPDATE church_members SET activity_seen_id = ? WHERE church_id = ? AND account_id = ? AND (activity_seen_id IS NULL OR activity_seen_id < ?)'
        )
        .bind(entry, church, identity.sub, entry)
        .run()
      return jsonResponse({ seen: entry > (library.seen ?? '') ? entry : library.seen })
    }

    if (sub === 'new') {
      const since = library.seen
      const counted = await db
        .prepare(`SELECT count(*) AS n FROM activity a WHERE (a.library_id = ? OR a.church_id = ?) AND ${ITEMS}
          AND (? IS NULL OR a.activity_id > ?) AND (a.actor_account_id IS NULL OR a.actor_account_id <> ?)`)
        .bind(library.id, church, since, since, identity.sub)
        .first<{ n: number }>()
      return jsonResponse({ count: (counted as { n: number }).n })
    }

    const limit = Math.min(Math.max(Number(params.get('limit')) || DEFAULT_LIMIT, 1), MAX_LIMIT)
    const before = params.get('before')
    if (before !== null && !ENTRY_ID.test(before)) throw new Refusal(400, 'Invalid entry')
    const kinds = (params.get('kinds') ?? '').split(',').filter(Boolean)
    if (kinds.some(kind => !(ACTIVITY_KINDS as readonly string[]).includes(kind)))
      throw new Refusal(400, 'Invalid kind')
    const person = params.get('person')
    const search = (params.get('song') ?? '').trim()
    if (search.length > MAX_SONG_SEARCH) throw new Refusal(400, 'That song search is too long')
    const where = ['(a.library_id = ? OR a.church_id = ?)', ITEMS]
    const values: unknown[] = [library.id, church]
    if (before) {
      where.push('a.activity_id < ?')
      values.push(before)
    }
    if (kinds.length) {
      where.push(`a.kind IN (${kinds.map(() => '?').join(', ')})`)
      values.push(...kinds)
    }
    if (person) {
      where.push('a.actor_account_id = ?')
      values.push(person)
    }
    if (search) {
      where.push("s.title LIKE ? ESCAPE '\\'")
      values.push(`%${search.replace(/[\\%_]/g, '\\$&')}%`)
    }
    const { results } = await db
      .prepare(`SELECT a.activity_id AS id, a.kind, a.at, a.song_uuid AS songUuid, s.song_id AS songId, s.title,
        s.deleted_at AS deletedAt, a.batch_id AS batch, a.summary, a.actor_account_id AS actorId, p.name AS actorName,
        a.subject_account_id AS subjectId, sp.name AS subjectName,
        CASE WHEN a.batch_id IS NULL THEN 1 ELSE (SELECT count(*) FROM activity b WHERE b.library_id = a.library_id AND b.batch_id = a.batch_id) END AS count
        FROM activity a
        LEFT JOIN library_songs s ON s.library_id = a.library_id AND s.song_uuid = a.song_uuid
        LEFT JOIN accounts p ON p.account_id = a.actor_account_id
        LEFT JOIN accounts sp ON sp.account_id = a.subject_account_id
        WHERE ${where.join(' AND ')} ORDER BY a.activity_id DESC LIMIT ${limit + 1}`)
      .bind(...values)
      .all<Row>()
    return jsonResponse({
      items: results.slice(0, limit).map(row => item(row, identity.sub, library.role === 'admin')),
      more: results.length > limit,
      // (how far this person had read when they asked: what is newer than it is new to them)
      seen: library.seen,
    })
  })
  return answer.then(response => privateResponse(response, 'private, no-store'))
}
