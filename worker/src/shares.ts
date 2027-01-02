/**
 * Anonymous setlist shares (docs/SHARING.md, "On the server"): a link that lets anyone who holds it read
 * one real setlist and its songs, with no account, until it expires or its leader stops it. It is no copy: the Worker
 * reads the setlist and its songs from where they are kept, so the link always shows their current state (a key
 * changed, a chart fixed) and is never updated. `shares` in D1 only says whether the link may still be served, and the
 * Worker checks it on every read, so expiry and stopping hold whenever the daily cleanup last ran.
 *
 *   POST   /api/v2/shares            { setlistId }  a leader makes a share → { shareId, expiresAt }
 *   GET    /api/v2/shares?setlistId  the leader's live share of a setlist → { shareId, expiresAt }, or 404
 *   DELETE /api/v2/shares/<id>       a leader stops it
 *   GET    /api/v2/shares/<id>       anyone with the link: the setlist and its songs (see `read`); 304 for the copy they
 *                                  hold, 404 for a link that never was, 410 for one that ended
 *
 * A leader is whoever may write the setlist: its owner (a personal setlist), or a writer or admin of the church of its
 * team. What a reader is given leaves out what is the church's own: who made the setlist, accounts, the rest of its record.
 */

import { z } from 'zod'
import { entryNow } from '../../src/js/old-names.ts'
import { sha256Hex } from '../../src/js/utils/bytes.ts'
import type { D1Db } from './d1.ts'
import type { Env } from './env.ts'
import { etagMatches, jsonResponse, Refusal } from './http.ts'
import { SETLIST_ID } from './personal-contract.ts'
import { readBody } from './request.ts'
import { insertInto, query, sql } from './sql.ts'

const DAY = 24 * 60 * 60 * 1000
/** A share lasts two weeks after its setlist's date */
const LIFETIME_DAYS = 14

/** `sh_` and 128 random bits: no one finds it by trying */
function newShareId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return `sh_${btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')}`
}

/**
 * When a share ends: two weeks after the setlist's date (the end of that day), but never less than a day from now, so a
 * link made for a setlist whose date has long passed is not dead when it is given out. (A setlist always has a date.)
 */
function expiryFor(date: string, now: Date): string {
  const end = Date.parse(`${date}T23:59:59.999Z`) + LIFETIME_DAYS * DAY
  return new Date(Math.max(end, now.getTime() + DAY)).toISOString()
}

// The original deadline is a minimum. Moving the service later extends every view of the link.
const shareDates = sql`SELECT sh.*, MAX(sh.expires_at, COALESCE(date(s.date, ${`+${LIFETIME_DAYS} days`}) || 'T23:59:59.999Z', sh.expires_at)) AS ends
  FROM shares sh JOIN setlists s ON s.setlist_id = sh.setlist_id`

interface ShareRow {
  share_id: string
  setlist_id: string
  ends: string
  stopped_at: string | null
}

async function writableSetlist(
  db: D1Db,
  account: string,
  setlistId: string
): Promise<{ date: string } | null> {
  return query(
    db,
    sql`SELECT s.date FROM setlists s WHERE s.setlist_id = ${setlistId} AND (s.account_id = ${account} OR EXISTS (
      SELECT 1 FROM teams t JOIN churches c ON c.church_id = t.church_id
      JOIN church_members m ON m.church_id = c.church_id
      WHERE t.space_id = s.space_id AND t.ended_at IS NULL AND c.ended_at IS NULL
        AND m.account_id = ${account} AND m.role IN ('admin', 'writer')))`
  ).first<{ date: string }>()
}

interface SetlistRead {
  setlist_id: string
  date: string
  time: string
  type: string
  name: string
  leader_name: string | null
  leader_account_name: string | null
  body: string
  songs: string
  version: number
  library_id: string
}

interface SongRead {
  song_uuid: string
  song_id: string
  title: string
  ccli: string | null
  song_key: string | null
  licence: string | null
  is_default: number
  version_of: string | null
  version_label: string
  bundle_ref: string | null
  deleted_at: string | null
  version: number
}

/** What a share shows: the setlist, with its leader's name, and each of its songs with its chart */
async function read(db: D1Db, setlistId: string) {
  const setlist = await query(
    db,
    sql`SELECT s.setlist_id, s.date, s.time, s.type, s.name, s.leader_name, a.name AS leader_account_name,
      s.body, s.songs, s.version, l.library_id
      FROM setlists s LEFT JOIN accounts a ON a.account_id = s.leader_id
      JOIN libraries l ON l.account_id = s.account_id OR l.church_id = (
        SELECT t.church_id FROM teams t WHERE t.space_id = s.space_id)
      WHERE s.setlist_id = ${setlistId}`
  ).first<SetlistRead>()
  if (!setlist) return null
  const entries = (JSON.parse(setlist.songs) as Record<string, unknown>[]).map(entryNow)
  // (the leader's note is for everyone; nothing else in the body leaves the space)
  const { note } = JSON.parse(setlist.body) as { note?: unknown }
  const uuids = [...new Set(entries.map(entry => String(entry.songUuid)))]
  const { results } = uuids.length
    ? await query(
        db,
        sql`SELECT song_uuid, song_id, title, ccli, song_key, licence, is_default, version_of, version_label, bundle_ref, version, deleted_at
          FROM library_songs WHERE library_id = ${setlist.library_id} AND song_uuid IN (SELECT value FROM json_each(${JSON.stringify(uuids)}))`
      ).all<SongRead>()
    : { results: [] }
  return {
    setlist: {
      setlistId: setlist.setlist_id,
      date: setlist.date,
      time: setlist.time,
      type: setlist.type,
      name: setlist.name,
      leader: setlist.leader_account_name ?? setlist.leader_name,
      ...(typeof note === 'string' && note ? { note } : {}),
      songs: entries,
    },
    rows: results,
    version: setlist.version,
  }
}

async function chartBundles(results: SongRead[], bucket: NonNullable<Env['SONG_BUCKET']>) {
  return Promise.all(
    results.map(async row => {
      const object = row.bundle_ref ? await bucket.get(row.bundle_ref) : null
      return {
        songUuid: row.song_uuid,
        songId: row.song_id,
        title: row.title,
        ccli: row.ccli,
        key: row.song_key,
        licence: row.licence,
        isDefault: row.is_default === 1,
        versionOf: row.version_of,
        versionLabel: row.version_label,
        version: row.version,
        ...(row.deleted_at ? { deletedChart: true } : {}),
        // (a song with no chart yet is a title)
        bundle: object ? JSON.parse(await object.text()) : null,
      }
    })
  )
}

export async function readShare(
  db: D1Db,
  bucket: NonNullable<Env['SONG_BUCKET']>,
  request: Request,
  shareId: string,
  now: Date
) {
  const row = await query(db, sql`${shareDates} WHERE sh.share_id = ${shareId}`).first<ShareRow>()
  if (!row) throw new Refusal(404, 'No such share')
  if (row.stopped_at !== null || row.ends <= now.toISOString())
    throw new Refusal(410, 'This share has ended')
  const shown = await read(db, row.setlist_id)
  if (!shown) throw new Refusal(404, 'No such share')
  const { setlist, rows, version } = shown
  const fingerprint = JSON.stringify([
    shareId,
    row.ends,
    version,
    setlist.leader,
    rows.map(song => [song.song_uuid, song.version, song.bundle_ref]).sort(),
  ])
  const etag = `"${(await sha256Hex(fingerprint)).slice(0, 32)}"`
  const headers = {
    ETag: etag,
    'Cache-Control': 'no-cache',
    'X-Robots-Tag': 'noindex, nofollow',
  }
  if (etagMatches(request, etag)) return new Response(null, { status: 304, headers })
  return Response.json(
    { shareId, expiresAt: row.ends, setlist, songs: await chartBundles(rows, bucket) },
    { headers }
  )
}

export async function findShare(db: D1Db, account: string, request: Request, now: Date) {
  const url = new URL(request.url)
  const setlistId = url.searchParams.get('setlistId') ?? ''
  if (!SETLIST_ID.test(setlistId) || !(await writableSetlist(db, account, setlistId)))
    throw new Refusal(404, 'No such setlist')
  const row = await query(
    db,
    sql`SELECT * FROM (${shareDates}) WHERE setlist_id = ${setlistId} AND stopped_at IS NULL AND ends > ${now.toISOString()}`
  ).first<ShareRow>()
  if (!row) throw new Refusal(404, 'This setlist is not shared')
  return jsonResponse({ shareId: row.share_id, expiresAt: row.ends })
}

/** The setlist that a share is of */
export const shareTarget = z.object({
  setlistId: z.string({ error: 'No such setlist' }).regex(SETLIST_ID, 'No such setlist'),
})

export async function createShare(db: D1Db, account: string, request: Request, now: Date) {
  const { setlistId } = await readBody(request, shareTarget)
  const setlist = await writableSetlist(db, account, setlistId)
  if (!setlist) throw new Refusal(404, 'No such setlist')
  const id = newShareId()
  const expiresAt = expiryFor(setlist.date, now)
  const [, inserted] = await db.batch([
    query(
      db,
      sql`UPDATE shares SET stopped_at = ${now.toISOString()} WHERE share_id IN
          (SELECT share_id FROM (${shareDates}) WHERE setlist_id = ${setlistId} AND stopped_at IS NULL AND ends <= ${now.toISOString()})`
    ),
    query(
      db,
      sql`${insertInto('shares', {
        share_id: id,
        setlist_id: setlistId,
        created_by: account,
        created_at: now.toISOString(),
        expires_at: expiresAt,
      })} ON CONFLICT(setlist_id) WHERE stopped_at IS NULL DO NOTHING`
    ),
  ])
  if (!inserted.meta.changes) {
    const existing = await query(
      db,
      sql`${shareDates} WHERE sh.setlist_id = ${setlistId} AND sh.stopped_at IS NULL`
    ).first<ShareRow>()
    /* v8 ignore next -- the winning share was stopped between the conditional insert and the lookup */
    if (!existing) throw new Refusal(409, 'The share changed. Try again')
    return jsonResponse(
      {
        error: 'This setlist is already shared',
        shareId: existing.share_id,
        expiresAt: existing.ends,
      },
      409
    )
  }
  return jsonResponse({ shareId: id, expiresAt }, 201)
}

// Check whether the caller can write this setlist even on an unsupported method.
export async function stopShare(
  db: D1Db,
  account: string,
  shareId: string | undefined,
  now: Date,
  stop: boolean
) {
  const row = shareId
    ? await query(db, sql`SELECT * FROM shares WHERE share_id = ${shareId}`).first<ShareRow>()
    : null
  // (a share is not described to someone who may not write its setlist)
  if (!row || !(await writableSetlist(db, account, row.setlist_id)))
    throw new Refusal(404, 'No such share')
  if (stop) {
    await query(
      db,
      sql`UPDATE shares SET stopped_at = ${now.toISOString()}
      WHERE share_id = ${row.share_id} AND stopped_at IS NULL`
    ).run()
    return new Response(null, { status: 204 })
  }
  throw new Refusal(404, 'Not found')
}

/**
 * The daily cleanup: the rows of shares that ended (expired or stopped) a week ago. Reads already refuse an ended
 * share whether or not this has run, and a share keeps no objects, so this only tidies the table.
 */
export async function removeEndedShares(db: D1Db, now = new Date()): Promise<number> {
  const old = new Date(now.getTime() - 7 * DAY).toISOString()
  const removed = await query(
    db,
    sql`DELETE FROM shares WHERE stopped_at <= ${old} OR share_id IN (SELECT share_id FROM (${shareDates}) WHERE stopped_at IS NULL AND ends <= ${old})`
  ).run()
  return removed.meta.changes
}
