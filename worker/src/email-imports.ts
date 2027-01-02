/**
 * Setlists read from forwarded emails (docs/EMAIL_IMPORT.md), held in D1 (`email_imports`) by the address they came
 * from, for a week or until the setlist is made. The account that has that address (`account_emails`) sees them,
 * whichever device it opens Chordless on: so an iPhone's Home Screen app finds one whose link opened in Safari, and an
 * address that has no account yet finds its imports once it signs in.
 *
 *   GET    /api/v2/email-imports        the signed-in account's: [{ id, receivedAt, name, date, songs }], newest first
 *   GET    /api/v2/email-imports/<id>   one of them: { id, receivedAt, setlist }
 *   GET    /api/v2/email-imports/<id>/charts
 *                                    the charts of its songs: { charts: [{ filename, chordpro }] }
 *   DELETE /api/v2/email-imports/<id>   made, or not wanted
 *   GET    /api/v2/email-imports/<id>/leader?team=<space id>
 *                                    which of the team's worship leaders the email's leader is, by their address:
 *                                    { leaderId } (an account id), or { leaderId: null } for none of them
 *
 * What is held is what the reply says (titles, keys, CCLI numbers, the date, the leader's name and address) and what the leader wrote
 * beside the songs, for the setlist's note; and the ChordPro read from each chart, never its PDF or the rest of the email. A chart is kept in R2
 * and never in D1 (docs/CENTRAL_STORAGE.md) but for these, which are here for a week at most and go with their row (the owner, 2026-12-30). The page checks it as untrusted (checkImport, src/js/import/check-import.ts).
 */
import type { ChartInfo, ImportedSetlist } from '../../src/js/import/email-setlist.ts'
import { ulid } from '../../src/js/ulid.ts'
import type { D1Db } from './d1.ts'
import type { Env } from './env.ts'
import { jsonResponse, privateResponse, Refusal, refusing } from './http.ts'
import { requireSession } from './identity.ts'
import { insertInto, query, sql } from './sql.ts'

/** How long one is kept for */
export const KEPT_FOR_MS = 7 * 24 * 60 * 60 * 1000

/** The most one address keeps: a leader forwards one a week; more is a mistake, or abuse */
const MOST_PER_SENDER = 20

/** What is kept of each: `checkImport` cuts a setlist down far below this */
const MOST_BYTES = 256 * 1024

/** Those whose week is over are removed */
async function sweep(db: D1Db, now: Date): Promise<void> {
  await query(db, sql`DELETE FROM email_imports WHERE expires_at <= ${now.toISOString()}`).run()
}

/**
 * What an email is known by while its setlist is held: a hash of its Message-ID, so the same email delivered again (a mail
 * server retries one it was not sure arrived) is recognised, without keeping the Message-ID itself
 */
export async function messageKey(messageId: string): Promise<string> {
  const bytes = new TextEncoder().encode(messageId.trim())
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Is a setlist from this email (by `messageKey`) already held for this address? */
export async function isHeld(
  db: D1Db,
  sender: string,
  key: string,
  now = new Date()
): Promise<boolean> {
  const row = await query(
    db,
    sql`SELECT 1 AS held FROM email_imports
        WHERE sender_email = ${sender.toLowerCase()} AND expires_at > ${now.toISOString()} AND json_extract(body, '$.messageKey') = ${key}`
  ).first<{ held: number }>()
  return row !== null
}

/** A chart that came with an email: the ChordPro read from it, by its file's name, which is how a song of the setlist names it */
export interface HeldChart {
  filename: string
  chordpro: string
}

/** The charts of the songs of a setlist, as they are held. Two different ones of one name are neither, as it is not known which song each is of */
export function chartsToHold(setlist: ImportedSetlist, charts: ChartInfo[]): HeldChart[] {
  const wanted = new Set([...setlist.songs, ...setlist.unlisted].map(song => song.chartFilename))
  const found = new Map<string, Set<string>>()
  for (const { filename, chordpro } of charts)
    if (chordpro && wanted.has(filename))
      found.set(filename, (found.get(filename) ?? new Set()).add(chordpro))
  return [...found].flatMap(([filename, texts]) => {
    const [chordpro] = texts
    return chordpro && texts.size === 1 ? [{ filename, chordpro }] : []
  })
}

/**
 * Keep a setlist read from an email from this address; returns its id. The email's `messageKey`, if it had a Message-ID, is
 * kept in the body with it (`isHeld`), and so are its charts: the setlist is held without them if they are too much to keep.
 */
export async function holdImport(
  db: D1Db,
  sender: string,
  setlist: ImportedSetlist,
  {
    now = new Date(),
    key = null,
    charts = [],
  }: { now?: Date; key?: string | null; charts?: HeldChart[] } = {}
): Promise<string> {
  const known = key ? { ...setlist, messageKey: key } : setlist
  const whole = JSON.stringify(charts.length ? { ...known, charts } : known)
  const body = whole.length > MOST_BYTES ? JSON.stringify(known) : whole
  if (body.length > MOST_BYTES) throw new Error('That setlist is too big to keep')
  await sweep(db, now)
  const id = ulid(now.getTime())
  const address = sender.toLowerCase()
  await db.batch([
    query(
      db,
      insertInto('email_imports', {
        sender_email: address,
        import_id: id,
        body,
        created_at: now.toISOString(),
        expires_at: new Date(now.getTime() + KEPT_FOR_MS).toISOString(),
      })
    ),
    // (the oldest go once an address has more than it should)
    query(
      db,
      sql`DELETE FROM email_imports WHERE sender_email = ${address} AND import_id NOT IN
          (SELECT import_id FROM email_imports WHERE sender_email = ${address} ORDER BY import_id DESC LIMIT ${MOST_PER_SENDER})`
    ),
  ])
  return id
}

interface Row {
  import_id: string
  body: string
  created_at: string
}

/** What is held but its charts, which are asked for by themselves: the list of those waiting is asked for often */
const WITHOUT_CHARTS = sql`json_remove(body, '$.charts')`

/** The imports from every address of this account that are still waiting */
const waitingFor = (account: string, at: string) =>
  sql`sender_email IN (SELECT email FROM account_emails WHERE account_id = ${account}) AND expires_at > ${at}`

function summary(row: Row) {
  const setlist = JSON.parse(row.body) as Partial<ImportedSetlist>
  return {
    id: row.import_id,
    receivedAt: row.created_at,
    name: typeof setlist.name === 'string' ? setlist.name : '',
    date: typeof setlist.date === 'string' ? setlist.date : '',
    songs: Array.isArray(setlist.songs) ? setlist.songs.length : 0,
  }
}

export function handleEmailImports(
  request: Request,
  env: Env,
  action: 'list' | 'read' | 'charts' | 'leader' | 'delete' | 'unsupported',
  id: string
): Promise<Response> {
  const answer = refusing(async () => {
    if (!env.DB) throw new Refusal(503, 'Email import is not available')
    const identity = await requireSession(request, env)
    // Hono dispatches HEAD to GET. The original API authenticates it, then refuses it.
    if (request.method === 'HEAD') throw new Refusal(404, 'Not found')
    const db = env.DB
    const own = waitingFor(identity.sub, new Date().toISOString())

    if (action === 'leader') {
      // A church's team is led only by its worship leaders, whose addresses a device is never given (team-setlists.ts): so
      // the Worker says which of them the email's leader is. Only for an import of the person's own, and a team of a church
      // they are in, so that it says nothing of an address they did not have already in an email they forwarded.
      const team = new URL(request.url).searchParams.get('team') ?? ''
      const row = await query(
        db,
        sql`SELECT lead.account_id AS leader FROM email_imports i
            JOIN account_emails e ON e.email = lower(trim(json_extract(i.body, '$.leader.email')))
            JOIN teams t ON t.space_id = ${team} AND t.ended_at IS NULL
            JOIN churches c ON c.church_id = t.church_id AND c.ended_at IS NULL
            JOIN church_members me ON me.church_id = c.church_id AND me.account_id = ${identity.sub}
            JOIN church_members lead ON lead.church_id = c.church_id AND lead.account_id = e.account_id
              AND lead.role IN ('writer', 'admin')
            WHERE i.import_id = ${id} AND ${own}`
      ).first<{ leader: string }>()
      return jsonResponse({ leaderId: row?.leader ?? null })
    }

    if (action === 'list') {
      const { results } = await query(
        db,
        sql`SELECT import_id, ${WITHOUT_CHARTS} AS body, created_at FROM email_imports WHERE ${own} ORDER BY import_id DESC`
      ).all<Row>()
      return jsonResponse({ imports: results.map(summary) })
    }
    if (action === 'read') {
      const row = await query(
        db,
        sql`SELECT import_id, ${WITHOUT_CHARTS} AS body, created_at FROM email_imports WHERE import_id = ${id} AND ${own}`
      ).first<Row>()
      if (!row) throw new Refusal(404, 'That setlist is not waiting any more')
      return jsonResponse({
        id: row.import_id,
        receivedAt: row.created_at,
        setlist: JSON.parse(row.body),
      })
    }
    if (action === 'charts') {
      const row = await query(
        db,
        sql`SELECT json_extract(body, '$.charts') AS charts FROM email_imports WHERE import_id = ${id} AND ${own}`
      ).first<{ charts: string | null }>()
      if (!row) throw new Refusal(404, 'That setlist is not waiting any more')
      return jsonResponse({ charts: row.charts ? JSON.parse(row.charts) : [] })
    }
    if (action === 'delete') {
      await query(db, sql`DELETE FROM email_imports WHERE import_id = ${id} AND ${own}`).run()
      return jsonResponse({ ok: true })
    }
    throw new Refusal(404, 'Not found')
  })
  // One person's, so no shared cache keeps it, and nothing keeps a refusal
  return answer.then(response => privateResponse(response, 'private, no-store'))
}
