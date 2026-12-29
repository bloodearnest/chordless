/**
 * What a person keeps for themselves, on the server (docs/PERSONAL_LAYER.md, docs/CENTRAL_STORAGE.md): their overlay
 * of each setlist and of each song, and the settings that describe them, as one document the account owns. Only the
 * signed-in account reads or writes its own, and nothing of it is kept by a shared cache. The Worker checks the document
 * is of the shape and size it should be. What is in a setlist's or song's overlay is the client's, and so is a setting or a
 * part of the document that the Worker does not know: it is a newer app's, and is kept as it came
 * (docs/FORWARD_COMPATIBILITY.md). A write names the version it was made from and is refused, with the current document, if
 * another device wrote first. What the account can no longer reach (a setlist of a church it has left) is left out of what is
 * read and of what is kept: the person's own copy of it stays on their device.
 *
 *   GET /api/account/overlays   { version, body }; version 0 and an empty body for an account that has none
 *   PUT /api/account/overlays   { baseVersion, body } → { version }, or 409 with { current: { version, body } }
 *
 * body: { settings: { <setting>: text }, setlists: { <setlist id>: {…} }, songs: { <song uuid>: {…} } }
 *
 * A deletion is said, not left out (docs/SYNC_ARCHITECTURE.md): a setting deleted is `null`, a setlist's or song's overlay with
 * nothing left is `{}`. What is left out is what the account cannot reach, which a device keeps.
 */
import { dataVersionOf } from '../../src/js/sync/data-version.ts'
import {
  PERSONAL_PREFERENCE_KEYS,
  RETIRED_PREFERENCE_KEYS,
} from '../../src/js/sync/personal-preference-keys.ts'
import type { D1Db } from './d1.ts'
import { conditionalJson, isRecord, limitedJson, Refusal, readJson } from './http.ts'
import { SETLIST_ID } from './personal-contract.ts'
import { mayLeaveOut, putBack } from './put-back.ts'
import { insertInto, query, sql } from './sql.ts'

const MAX_DOCUMENT_BYTES = 1024 * 1024

interface Overlays {
  /** A setting's text, or null where it was deleted. (One the Worker does not know may be anything) */
  settings: Record<string, unknown>
  setlists: Record<string, Record<string, unknown>>
  songs: Record<string, Record<string, unknown>>
  /** A part that a newer app keeps */
  [part: string]: unknown
}

const empty = (): Overlays => ({ settings: {}, setlists: {}, songs: {} })

/** The document as the client sent it, or the reason it is not one */
function parse(value: unknown): Overlays | string {
  if (!isRecord(value)) return 'The overlays are an object'
  if (limitedJson(value, MAX_DOCUMENT_BYTES) === null) return 'The overlays are too large'
  const { settings = {}, setlists = {}, songs = {}, ...rest } = value
  if (!isRecord(settings) || !isRecord(setlists) || !isRecord(songs)) return 'Not overlays'
  const known: readonly string[] = PERSONAL_PREFERENCE_KEYS
  for (const [key, text] of Object.entries(settings)) {
    // (a retired setting, from a device not yet updated, is dropped below, and one of a newer app's is kept: neither is a reason to
    // refuse the rest, which would stop all a person keeps from being saved)
    if (known.includes(key) && typeof text !== 'string' && text !== null)
      return `Not a setting: ${key}`
  }
  for (const [id, overlay] of Object.entries(setlists))
    if (!SETLIST_ID.test(id) || !isRecord(overlay)) return `Not a setlist overlay: ${id}`
  for (const [id, overlay] of Object.entries(songs))
    if (id.length < 1 || id.length > 200 || !isRecord(overlay)) return `Not a song overlay: ${id}`
  const kept = Object.fromEntries(
    Object.entries(settings).filter(([key]) => !RETIRED_PREFERENCE_KEYS.includes(key))
  )
  return { ...rest, settings: kept, setlists, songs } as Overlays
}

/** The setlists of these ids that the account may reach: its own, and those of teams of churches it is in */
async function reachableSetlists(db: D1Db, account: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set()
  const { results } = await query(
    db,
    sql`SELECT s.setlist_id FROM setlists s WHERE s.setlist_id IN (SELECT value FROM json_each(${JSON.stringify(ids)})) AND (s.account_id = ${account}
      OR EXISTS (SELECT 1 FROM teams t JOIN churches c ON c.church_id = t.church_id
        JOIN church_members m ON m.church_id = c.church_id AND m.account_id = ${account}
        WHERE t.space_id = s.space_id AND c.ended_at IS NULL))`
  ).all<{ setlist_id: string }>()
  return new Set(results.map(row => row.setlist_id))
}

/** The songs of these uuids that are in a library the account may reach: its own, or its churches' */
async function reachableSongs(db: D1Db, account: string, uuids: string[]): Promise<Set<string>> {
  if (!uuids.length) return new Set()
  const { results } = await query(
    db,
    sql`SELECT ls.song_uuid FROM library_songs ls JOIN libraries l ON l.library_id = ls.library_id
      WHERE ls.song_uuid IN (SELECT value FROM json_each(${JSON.stringify(uuids)})) AND (l.account_id = ${account}
      OR EXISTS (SELECT 1 FROM churches c JOIN church_members m ON m.church_id = c.church_id AND m.account_id = ${account}
        WHERE c.church_id = l.church_id AND c.ended_at IS NULL))`
  ).all<{ song_uuid: string }>()
  return new Set(results.map(row => row.song_uuid))
}

/** What was put back into an overlay that was sent with nothing in it is not: that is how a deletion is said, of all there was */
function withoutDeleted(whole: Overlays, sent: Overlays): Overlays {
  const of = (part: 'setlists' | 'songs') =>
    Object.fromEntries(
      Object.entries(whole[part]).map(([id, overlay]) => [
        id,
        Object.keys(sent[part][id]).length ? overlay : {},
      ])
    )
  return { ...whole, setlists: of('setlists'), songs: of('songs') }
}

/** The document without what the account cannot reach */
async function reachable(db: D1Db, account: string, overlays: Overlays): Promise<Overlays> {
  const setlists = await reachableSetlists(db, account, Object.keys(overlays.setlists))
  const songs = await reachableSongs(db, account, Object.keys(overlays.songs))
  const only = (from: Overlays['setlists'], keep: Set<string>) =>
    Object.fromEntries(Object.entries(from).filter(([id]) => keep.has(id)))
  return {
    ...overlays,
    setlists: only(overlays.setlists, setlists),
    songs: only(overlays.songs, songs),
  }
}

async function current(db: D1Db, account: string): Promise<{ version: number; body: Overlays }> {
  const row = await query(
    db,
    sql`SELECT body, version FROM account_overlays WHERE account_id = ${account}`
  ).first<{ body: string; version: number }>()
  if (!row) return { version: 0, body: empty() }
  return { version: row.version, body: await reachable(db, account, JSON.parse(row.body)) }
}

export async function readOverlays(db: D1Db, account: string, request: Request) {
  const data = await current(db, account)
  return conditionalJson(request, data, 'private, no-cache')
}

export async function writeOverlays(db: D1Db, account: string, request: Request) {
  const sent = await readJson(request)
  const base = sent.baseVersion
  if (!Number.isInteger(base) || (base as number) < 0)
    throw new Refusal(400, 'A write needs the version it was made from')
  let overlays = parse(sent.body)
  if (typeof overlays === 'string') throw new Refusal(400, overlays)
  const known = dataVersionOf(request.headers)
  if (mayLeaveOut('overlays', known))
    overlays = withoutDeleted(
      putBack('overlays', (await current(db, account)).body, overlays, known),
      overlays
    )
  const body = JSON.stringify(await reachable(db, account, overlays))
  const now = new Date().toISOString()
  try {
    const result =
      base === 0
        ? await query(
            db,
            insertInto('account_overlays', {
              account_id: account,
              body,
              version: 1,
              modified_at: now,
            })
          ).run()
        : await query(
            db,
            sql`UPDATE account_overlays SET body = ${body}, version = version + 1, modified_at = ${now}
      WHERE account_id = ${account} AND version = ${base as number}`
          ).run()
    if (result.meta.changes) return Response.json({ version: (base as number) + 1 })
  } catch (error) {
    /* v8 ignore next -- an unexpected Cloudflare D1 database failure must propagate to the Worker error handler */
    if (!/UNIQUE constraint failed|PRIMARY KEY/i.test(String(error))) throw error
  }
  // (another device wrote first, or there was nothing to write from: here is what is kept now)
  return Response.json(
    { error: 'The overlays changed', current: await current(db, account) },
    { status: 409 }
  )
}
