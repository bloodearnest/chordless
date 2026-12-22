/**
 * What a person keeps for themselves, on the server (docs/PERSONAL_LAYER.md, docs/CENTRAL_STORAGE.md step 5): their overlay
 * of each setlist and of each song, and the settings that describe them, as one document the account owns. Only the
 * signed-in account reads or writes its own, and nothing of it is kept by a shared cache. The Worker checks the document
 * is of the shape and size it should be and that the settings are known ones; what is in a setlist's or song's overlay
 * is the client's. A write names the version it was made from and is refused, with the current document, if another
 * device wrote first. What the account can no longer reach (a setlist of a church it has left) is left out of what is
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
import {
  PERSONAL_PREFERENCE_KEYS,
  RETIRED_PREFERENCE_KEYS,
} from '../../src/js/personal-preference-keys.ts'
import type { D1Db } from './d1.ts'
import { conditionalJson, isRecord, Refusal, readJson } from './http.ts'
import { SETLIST_ID } from './personal-contract.ts'

/** The largest the document may be (a setlist's state with its annotations is a few KB) */
const MAX_DOCUMENT_UNITS = 1024 * 1024

// The Cloudflare D1 database limits both a bound string and the complete row to
// 2,000,000 bytes. A UTF-16 code unit needs at most three bytes in UTF-8.
const MAX_D1_BYTES = 2_000_000
const TOO_LARGE = 'The overlays are too large'

function d1Json(value: unknown): string {
  const json = JSON.stringify(value)
  if (json.length * 3 > MAX_D1_BYTES && new TextEncoder().encode(json).byteLength > MAX_D1_BYTES)
    throw new Refusal(400, TOO_LARGE)
  return json
}

interface Overlays {
  /** A setting's text, or null where it was deleted */
  settings: Record<string, string | null>
  setlists: Record<string, Record<string, unknown>>
  songs: Record<string, Record<string, unknown>>
}

const empty = (): Overlays => ({ settings: {}, setlists: {}, songs: {} })

/** The document as the client sent it, or the reason it is not one */
function parse(value: unknown): Overlays | string {
  if (!isRecord(value)) return 'The overlays are an object'
  if (JSON.stringify(value).length > MAX_DOCUMENT_UNITS) return TOO_LARGE
  const { settings = {}, setlists = {}, songs = {}, ...rest } = value
  if (Object.keys(rest).length) return `Not part of the overlays: ${Object.keys(rest)[0]}`
  if (!isRecord(settings) || !isRecord(setlists) || !isRecord(songs)) return 'Not overlays'
  const known: readonly string[] = PERSONAL_PREFERENCE_KEYS
  for (const [key, text] of Object.entries(settings)) {
    // (a retired setting, from a device not yet updated, is dropped below: it is no reason to refuse the rest)
    if (RETIRED_PREFERENCE_KEYS.includes(key)) continue
    if (!known.includes(key) || (typeof text !== 'string' && text !== null))
      return `Not a setting: ${key}`
  }
  for (const [id, overlay] of Object.entries(setlists))
    if (!SETLIST_ID.test(id) || !isRecord(overlay)) return `Not a setlist overlay: ${id}`
  for (const [id, overlay] of Object.entries(songs))
    if (id.length < 1 || id.length > 200 || !isRecord(overlay)) return `Not a song overlay: ${id}`
  const kept = Object.fromEntries(
    Object.entries(settings).filter(([key]) => !RETIRED_PREFERENCE_KEYS.includes(key))
  )
  return { settings: kept, setlists, songs } as Overlays
}

/** The setlists of these ids that the account may reach: its own, and those of teams of churches it is in */
async function reachableSetlists(db: D1Db, account: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set()
  const { results } = await db
    .prepare(`SELECT s.setlist_id FROM setlists s WHERE s.setlist_id IN (SELECT value FROM json_each(?)) AND (s.account_id = ?
      OR EXISTS (SELECT 1 FROM teams t JOIN churches c ON c.church_id = t.church_id
        JOIN church_members m ON m.church_id = c.church_id AND m.account_id = ?
        WHERE t.space_id = s.space_id AND c.ended_at IS NULL))`)
    .bind(d1Json(ids), account, account)
    .all<{ setlist_id: string }>()
  return new Set(results.map(row => row.setlist_id))
}

/** The songs of these uuids that are in a library the account may reach: its own, or its churches' */
async function reachableSongs(db: D1Db, account: string, uuids: string[]): Promise<Set<string>> {
  if (!uuids.length) return new Set()
  const { results } = await db
    .prepare(`SELECT ls.song_uuid FROM library_songs ls JOIN libraries l ON l.library_id = ls.library_id
      WHERE ls.song_uuid IN (SELECT value FROM json_each(?)) AND (l.account_id = ?
      OR EXISTS (SELECT 1 FROM churches c JOIN church_members m ON m.church_id = c.church_id AND m.account_id = ?
        WHERE c.church_id = l.church_id AND c.ended_at IS NULL))`)
    .bind(d1Json(uuids), account, account)
    .all<{ song_uuid: string }>()
  return new Set(results.map(row => row.song_uuid))
}

/** The document without what the account cannot reach */
async function reachable(db: D1Db, account: string, overlays: Overlays): Promise<Overlays> {
  const setlists = await reachableSetlists(db, account, Object.keys(overlays.setlists))
  const songs = await reachableSongs(db, account, Object.keys(overlays.songs))
  const only = (from: Overlays['setlists'], keep: Set<string>) =>
    Object.fromEntries(Object.entries(from).filter(([id]) => keep.has(id)))
  return {
    settings: overlays.settings,
    setlists: only(overlays.setlists, setlists),
    songs: only(overlays.songs, songs),
  }
}

async function current(db: D1Db, account: string): Promise<{ version: number; body: Overlays }> {
  const row = await db
    .prepare('SELECT body, version FROM account_overlays WHERE account_id = ?')
    .bind(account)
    .first<{ body: string; version: number }>()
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
  const overlays = parse(sent.body)
  if (typeof overlays === 'string') throw new Refusal(400, overlays)
  const body = d1Json(await reachable(db, account, overlays))
  const now = new Date().toISOString()
  try {
    const result =
      base === 0
        ? await db
            .prepare(
              'INSERT INTO account_overlays (account_id, body, version, modified_at) VALUES (?, ?, 1, ?)'
            )
            .bind(account, body, now)
            .run()
        : await db
            .prepare(
              'UPDATE account_overlays SET body = ?, version = version + 1, modified_at = ? WHERE account_id = ? AND version = ?'
            )
            .bind(body, now, account, base)
            .run()
    if (result.meta.changes) return Response.json({ version: (base as number) + 1 })
  } catch (error) {
    // The JSON may fit on its own while the account, version and timestamp push the row over.
    if (/SQLITE_TOOBIG|string or blob too big/i.test(String(error)))
      throw new Refusal(400, TOO_LARGE)
    /* v8 ignore next -- an unexpected Cloudflare D1 database failure must propagate to the Worker error handler */
    if (!/UNIQUE constraint failed|PRIMARY KEY/i.test(String(error))) throw error
  }
  // (another device wrote first, or there was nothing to write from: here is what is kept now)
  return Response.json(
    { error: 'The overlays changed', current: await current(db, account) },
    { status: 409 }
  )
}
