/**
 * Setlists read from forwarded emails (docs/EMAIL_IMPORT.md), held in D1 (`email_imports`) by the address they came
 * from, for a week or until the setlist is made. The account that has that address (`account_emails`) sees them,
 * whichever device it opens Chordless on: so an iPhone's Home Screen app finds one whose link opened in Safari, and an
 * address that has no account yet finds its imports once it signs in.
 *
 *   GET    /api/email-imports        the signed-in account's: [{ id, receivedAt, name, date, songs }], newest first
 *   GET    /api/email-imports/<id>   one of them: { id, receivedAt, setlist }
 *   DELETE /api/email-imports/<id>   made, or not wanted
 *
 * What is held is what the reply says (titles, keys, CCLI numbers, the date, the leader's name and address); never a
 * chart, a PDF or the email. The page checks it as it checks a link (checkImport, src/js/email-link.ts).
 */
import type { ImportedSetlist } from '../../src/js/email-setlist.ts'
import { ulid } from '../../src/js/ulid.ts'
import type { D1Db } from './d1.ts'
import type { Env } from './env.ts'
import { jsonResponse, privateResponse, Refusal, refusing } from './http.ts'
import { authenticate, SESSION_PROVIDER, sessionProvider } from './identity.ts'

const PATH = /^\/api\/email-imports(?:\/([0-9A-Z]{26}))?$/
export const isEmailImportPath = (path: string) => PATH.test(path)

/** How long one is kept for */
export const KEPT_FOR_MS = 7 * 24 * 60 * 60 * 1000

/** The most one address keeps: a leader forwards one a week; more is a mistake, or abuse */
const MOST_PER_SENDER = 20

/** What is kept of each: `checkImport` cuts a setlist down far below this */
const MOST_BYTES = 256 * 1024

/** Those whose week is over are removed */
async function sweep(db: D1Db, now: Date): Promise<void> {
  await db.prepare('DELETE FROM email_imports WHERE expires_at <= ?').bind(now.toISOString()).run()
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
  const row = await db
    .prepare(
      `SELECT 1 AS held FROM email_imports
        WHERE sender_email = ? AND expires_at > ? AND json_extract(body, '$.messageKey') = ?`
    )
    .bind(sender.toLowerCase(), now.toISOString(), key)
    .first<{ held: number }>()
  return row !== null
}

/**
 * Keep a setlist read from an email from this address; returns its id. The email's `messageKey`, if it had a Message-ID, is
 * kept in the body with it (`isHeld`): the page's `checkImport` leaves it out.
 */
export async function holdImport(
  db: D1Db,
  sender: string,
  setlist: ImportedSetlist,
  now = new Date(),
  key: string | null = null
): Promise<string> {
  const body = JSON.stringify(key ? { ...setlist, messageKey: key } : setlist)
  if (body.length > MOST_BYTES) throw new Error('That setlist is too big to keep')
  await sweep(db, now)
  const id = ulid(now.getTime())
  const address = sender.toLowerCase()
  await db.batch([
    db
      .prepare(
        'INSERT INTO email_imports (sender_email, import_id, body, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(
        address,
        id,
        body,
        now.toISOString(),
        new Date(now.getTime() + KEPT_FOR_MS).toISOString()
      ),
    // (the oldest go once an address has more than it should)
    db
      .prepare(
        `DELETE FROM email_imports WHERE sender_email = ? AND import_id NOT IN
          (SELECT import_id FROM email_imports WHERE sender_email = ? ORDER BY import_id DESC LIMIT ?)`
      )
      .bind(address, address, MOST_PER_SENDER),
  ])
  return id
}

interface Row {
  import_id: string
  body: string
  created_at: string
}

/** The imports from every address of this account */
const OWN = `sender_email IN (SELECT email FROM account_emails WHERE account_id = ?) AND expires_at > ?`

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
  now = () => new Date()
): Promise<Response> {
  const answer = refusing(async () => {
    if (!env.DB) throw new Refusal(503, 'Email import is not available')
    const identity = await authenticate(request, [sessionProvider(env)])
    if (!identity || identity.provider !== SESSION_PROVIDER) throw new Refusal(401, 'Sign in first')
    const match = PATH.exec(new URL(request.url).pathname)
    if (!match) throw new Refusal(404, 'Not found')
    const [, id] = match
    const db = env.DB
    const at = now().toISOString()

    if (!id && request.method === 'GET') {
      const { results } = await db
        .prepare(
          `SELECT import_id, body, created_at FROM email_imports WHERE ${OWN} ORDER BY import_id DESC`
        )
        .bind(identity.sub, at)
        .all<Row>()
      return jsonResponse({ imports: results.map(summary) })
    }
    if (id && request.method === 'GET') {
      const row = await db
        .prepare(
          `SELECT import_id, body, created_at FROM email_imports WHERE import_id = ? AND ${OWN}`
        )
        .bind(id, identity.sub, at)
        .first<Row>()
      if (!row) throw new Refusal(404, 'That setlist is not waiting any more')
      return jsonResponse({
        id: row.import_id,
        receivedAt: row.created_at,
        setlist: JSON.parse(row.body),
      })
    }
    if (id && request.method === 'DELETE') {
      await db
        .prepare(`DELETE FROM email_imports WHERE import_id = ? AND ${OWN}`)
        .bind(id, identity.sub, at)
        .run()
      return jsonResponse({ ok: true })
    }
    throw new Refusal(404, 'Not found')
  })
  // One person's, so no shared cache keeps it, and nothing keeps a refusal
  return answer.then(response => privateResponse(response, 'private, no-store'))
}
