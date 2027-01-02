/**
 * A person's own library and setlists on the server (docs/CENTRAL_STORAGE.md): the personal space. Only the signed-in account reads or writes its own; there is no
 * team, church or role in it. Setlists are rows of `setlists` with `account_id` set and no `space_id`, and are
 * written as Team setlists are (a version to write from, and a result for each change), with these rules:
 * every song must be in the person's own library, and the leader is nobody or the person.
 *
 *   PUT  /api/v2/account/library          makes the personal library if there is none, and says its id
 *   GET  /api/v2/account/library          what the account holds: { libraryId or null, songs, setlists } (makes nothing)
 *   GET  /api/v2/account/setlists         every one of them
 *   POST /api/v2/account/setlists/batch   { ops: [{ kind: 'setlist', op: 'put' | 'delete', id, baseVersion, record }] }
 */
import type { SpaceOp, SpaceOpResult, SpaceSetlist } from '../../src/js/sync/space-data-types.ts'
import { ulid } from '../../src/js/ulid.ts'
import type { D1Db } from './d1.ts'
import type { Env } from './env.ts'
import { isRecord, jsonResponse } from './http.ts'
import { SETLIST_ID } from './personal-contract.ts'
import { mayLeaveOut, putBack } from './put-back.ts'
import { setlistSnapshot } from './setlist-account.ts'
import { writeSetlistBatch } from './setlist-batch.ts'
import { Invalid, keptOf, parseSetlist } from './space-data.ts'
import { insertInto, query, type Sql, setting, sql } from './sql.ts'
import { fromRow, type SetlistRow, setlistColumns } from './team-setlists.ts'

/** The songs of a setlist are all in the person's own library (a library with no songs in it holds none) */
const ownSongs = (songs: string, account: string): Sql =>
  sql`NOT EXISTS (SELECT 1 FROM json_each(${songs}) s WHERE NOT EXISTS (
  SELECT 1 FROM library_songs ls JOIN libraries l ON l.library_id = ls.library_id
  WHERE l.account_id = ${account} AND ls.song_uuid = json_extract(s.value, '$.songUuid')))`

async function mine(db: D1Db, account: string, id: string): Promise<SpaceSetlist | null> {
  const row = await query(
    db,
    sql`SELECT * FROM setlists WHERE account_id = ${account} AND setlist_id = ${id}`
  ).first<SetlistRow>()
  return row ? fromRow(row) : null
}

async function apply(
  db: D1Db,
  account: string,
  value: unknown,
  known: number
): Promise<SpaceOpResult> {
  if (
    !isRecord(value) ||
    value.kind !== 'setlist' ||
    typeof value.id !== 'string' ||
    !SETLIST_ID.test(value.id)
  )
    return { status: 'invalid', error: 'Not a setlist or an id' }
  const op = value as unknown as SpaceOp
  const base = op.baseVersion
  if (base !== undefined && base !== null && (!Number.isInteger(base) || base < 1))
    return { status: 'invalid', error: 'Invalid version' }

  if (op.op === 'delete') {
    const result = await query(
      db,
      sql`DELETE
      FROM setlists
      WHERE account_id = ${account} AND setlist_id = ${op.id} AND (${base ?? null} IS NULL OR version = ${base ?? null})`
    ).run()
    if (result.meta.changes) return { status: 'ok', version: 0 }
    const row = await mine(db, account, op.id)
    return row ? { status: 'conflict', current: row } : { status: 'ok', version: 0 }
  }

  if (op.op !== 'put' || base === undefined)
    return { status: 'invalid', error: 'A write needs a base version' }
  let record: ReturnType<typeof parseSetlist>
  let kept: string | null
  try {
    record = parseSetlist(op.record, op.id)
    kept = keptOf(op.record)
  } catch (error) {
    /* v8 ignore next 3 -- parseSetlist throws only Invalid; anything else is a bug and must reach the Worker's error handler */
    if (error instanceof Invalid) return { status: 'invalid', error: error.message }
    throw error
  }
  if (base !== null && mayLeaveOut('setlist', known))
    record = putBack('setlist', await mine(db, account, op.id), record, known)
  if (record.leaderId !== null && record.leaderId !== account)
    return { status: 'invalid', error: 'The leader of your own setlist is you, or a name' }
  if (record.leaderId !== null && record.leaderName)
    return { status: 'invalid', error: 'The leader is you or a name, not both' }
  const columns = setlistColumns(record, new Date().toISOString())
  const allowed = ownSongs(columns.songs, account)
  try {
    const result = await query(
      db,
      base === null
        ? insertInto(
            'setlists',
            { account_id: account, setlist_id: op.id, ...columns, unknown: kept, version: 1 },
            allowed
          )
        : sql`UPDATE setlists SET ${setting({
            ...columns,
            unknown: sql`COALESCE(${kept}, unknown)`,
            version: sql`version + 1`,
          })}
          WHERE account_id = ${account} AND setlist_id = ${op.id} AND version = ${base} AND ${allowed}`
    ).run()
    if (result.meta.changes) return { status: 'ok', version: base === null ? 1 : base + 1 }
  } catch (error) {
    /* v8 ignore next -- an unexpected database failure must propagate to the Worker error handler */
    if (!/UNIQUE constraint failed|PRIMARY KEY/i.test(String(error))) throw error
    // (the id is taken: by one of ours, which is what to go on from, or by somebody else's, which is not ours to describe)
    return { status: 'conflict', current: await mine(db, account, op.id) }
  }
  const existing = await mine(db, account, op.id)
  if (existing && (base === null || existing.version !== base))
    return { status: 'conflict', current: existing }
  if (!existing && base !== null) return { status: 'missing' }
  return { status: 'invalid', error: 'A song is not in your library' }
}

export async function ensurePersonalLibrary(db: D1Db, account: string) {
  await query(
    db,
    sql`INSERT OR IGNORE INTO libraries (library_id, account_id, created_at) VALUES (${ulid()}, ${account}, ${new Date().toISOString()})`
  ).run()
  const library = await query(
    db,
    sql`SELECT library_id FROM libraries WHERE account_id = ${account}`
  ).first<{ library_id: string }>()
  return jsonResponse({ libraryId: library?.library_id })
}

export async function getPersonalLibrary(db: D1Db, account: string) {
  // What the account has on the server, without making a library: a device with a Personal space still on Drive asks, to learn
  // that another device has moved it (docs/CENTRAL_STORAGE.md)
  const held = await query(
    db,
    sql`SELECT l.library_id AS libraryId,
          (SELECT count(*) FROM library_songs s WHERE s.library_id = l.library_id) AS songs,
          (SELECT count(*) FROM setlists t WHERE t.account_id = l.account_id) AS setlists
          FROM libraries l WHERE l.account_id = ${account}`
  ).first<{ libraryId: string; songs: number; setlists: number }>()
  return jsonResponse(held ?? { libraryId: null, songs: 0, setlists: 0 })
}

export async function listPersonalSetlists(db: D1Db, account: string, request: Request) {
  const { results } = await query(
    db,
    sql`SELECT * FROM setlists WHERE account_id = ${account} ORDER BY date, setlist_id`
  ).all<SetlistRow>()
  // Kept by the browser and the service worker, and asked again each time (a 304 if nothing changed), as the
  // Team data is. Private: it is one person's, so a shared cache must not keep it for anyone else
  const data = { setlists: results.map(fromRow) }
  return setlistSnapshot(request, data, account)
}

export async function writePersonalSetlists(db: D1Db, account: string, request: Request, env: Env) {
  return writeSetlistBatch(request, env, (op, known) => apply(db, account, op, known))
}
