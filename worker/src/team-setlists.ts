/** Church team setlists: the same versioned changes used by the offline sync engine. */
import { entryNow } from '../../src/js/old-names.ts'
import { DATA_VERSION } from '../../src/js/sync/data-version.ts'
import type { SpaceOp, SpaceOpResult, SpaceSetlist } from '../../src/js/sync/space-data-types.ts'
import type { ChurchRequest } from './church-api.ts'
import type { D1Db } from './d1.ts'
import { isRecord, Refusal } from './http.ts'
import { withKept } from './kept-fields.ts'
import { SETLIST_ID } from './personal-contract.ts'
import { mayLeaveOut, putBack } from './put-back.ts'
import { setlistSnapshot } from './setlist-account.ts'
import { writeSetlistBatch } from './setlist-batch.ts'
import { Invalid, keptOf, parseSetlist } from './space-data.ts'
import { insertInto, query, type Sql, setting, sql } from './sql.ts'

/** What a setlist is written as, a team's or a person's own, but for whose it is, its version and what is kept beside it */
export const setlistColumns = (record: ReturnType<typeof parseSetlist>, now: string) => ({
  date: record.date,
  time: record.time,
  type: record.type,
  name: record.name,
  leader_id: record.leaderId,
  leader_name: record.leaderName ?? null,
  created_by: record.createdBy,
  created_at: record.createdAt,
  body: JSON.stringify(record.body),
  songs: JSON.stringify(record.songs),
  modified_at: now,
})

interface TeamAccess {
  church: string
  library: string
  role: string
  archived: string | null
}
export interface SetlistRow {
  setlist_id: string
  date: string
  time: string
  type: string
  name: string
  leader_id: string | null
  leader_name: string | null
  created_by: string | null
  created_at: string
  body: string
  songs: string
  unknown: string | null
  version: number
  modified_at: string
}
export function fromRow(row: SetlistRow): SpaceSetlist {
  const setlist: SpaceSetlist = {
    setlistId: row.setlist_id,
    date: row.date,
    time: row.time,
    type: row.type,
    name: row.name,
    leaderId: row.leader_id,
    leaderName: row.leader_name,
    createdBy: row.created_by,
    createdAt: row.created_at,
    body: JSON.parse(row.body),
    songs: (JSON.parse(row.songs) as SpaceSetlist['songs']).map(entryNow),
    version: row.version,
    modifiedAt: row.modified_at,
  }
  return withKept(setlist, row.unknown)
}
async function current(
  db: D1Db,
  team: string,
  id: string,
  account: string
): Promise<SpaceSetlist | null> {
  const row = await query(
    db,
    sql`SELECT s.* FROM setlists s JOIN teams t ON t.space_id = s.space_id
      JOIN churches c ON c.church_id = t.church_id JOIN church_members m ON m.church_id = c.church_id
      WHERE s.space_id = ${team} AND s.setlist_id = ${id} AND m.account_id = ${account} AND c.ended_at IS NULL`
  ).first<SetlistRow>()
  return row ? fromRow(row) : null
}

/**
 * Who may write a team's setlist (docs/PERSONAL_LAYER.md, "Who controls a setlist"), as a condition on `teams t` and
 * `church_members m`: an admin of the church, a worship leader who is on the team (`followed_teams` is who is on it), or the
 * worship leader who leads the setlist as it is stored
 */
const mayWrite = (setlist: string): Sql => sql`(m.role = 'admin' OR (m.role = 'writer' AND (
  EXISTS (SELECT 1 FROM followed_teams f WHERE f.space_id = t.space_id AND f.account_id = m.account_id)
  OR EXISTS (SELECT 1 FROM setlists led WHERE led.space_id = t.space_id AND led.setlist_id = ${setlist} AND led.leader_id = m.account_id))))`

const NOT_ALLOWED =
  'Only an admin, the leader of the setlist or a worship leader on the team can change it'

async function canStillWrite(
  db: D1Db,
  team: string,
  account: string,
  setlist: string
): Promise<boolean> {
  const row = await query(
    db,
    sql`SELECT 1 AS allowed FROM teams t JOIN churches c ON c.church_id = t.church_id
    JOIN church_members m ON m.church_id = c.church_id WHERE t.space_id = ${team} AND t.ended_at IS NULL
    AND c.ended_at IS NULL AND m.account_id = ${account} AND ${mayWrite(setlist)}`
  ).first()
  return Boolean(row)
}

/** Every request verifies active church membership; the write repeats the check atomically. */
export async function teamSetlists(
  { request, db, identity, env, params: { teamId: team } }: ChurchRequest,
  resource?: 'data' | 'batch'
) {
  const access = await query(
    db,
    sql`SELECT c.church_id AS church, l.library_id AS library, m.role, t.ended_at AS archived
      FROM teams t JOIN churches c ON c.church_id = t.church_id
      JOIN libraries l ON l.church_id = c.church_id JOIN church_members m ON m.church_id = c.church_id
      WHERE t.space_id = ${team} AND m.account_id = ${identity.sub} AND c.ended_at IS NULL`
  ).first<TeamAccess>()
  if (!access) throw new Refusal(404, 'No such team')
  if (resource === 'data') {
    const { results } = await query(
      db,
      sql`SELECT * FROM setlists WHERE space_id = ${team} ORDER BY date, setlist_id`
    ).all<SetlistRow>()
    const people = await query(
      db,
      sql`SELECT a.account_id AS id, a.name, a.created_at, m.joined_at, m.role
        FROM accounts a LEFT JOIN church_members m ON m.account_id = a.account_id AND m.church_id = ${access.church}
        WHERE m.account_id IS NOT NULL OR a.account_id IN (SELECT leader_id FROM setlists WHERE space_id = ${team} AND leader_id IS NOT NULL)
        ORDER BY a.account_id`
    ).all<{
      id: string
      name: string | null
      created_at: string
      joined_at: string | null
      role: string | null
    }>()
    const data = {
      setlists: results.map(fromRow),
      songs: [],
      people: people.results.map(person => ({
        personId: person.id,
        name: person.name || (person.id === identity.sub ? identity.email : person.id),
        emails: person.id === identity.sub ? [identity.email.toLowerCase()] : [],
        teamMember: `chordless:${person.id}`,
        mergedInto: null,
        version: 1,
        modifiedAt: person.joined_at ?? person.created_at,
        leaderEligible: person.role === 'writer' || person.role === 'admin',
      })),
      padSets: [],
      from: null,
    }
    return setlistSnapshot(request, data, identity.sub)
  }
  if (resource === 'batch') {
    return writeSetlistBatch(request, env, (op, known) =>
      applyTeamSetlist(db, team, access, identity.sub, op, known)
    )
  }
  throw new Refusal(404, 'Not found')
}

/** SQL predicates repeat access, song ownership and leader eligibility at the point of writing. */
export async function applyTeamSetlist(
  db: D1Db,
  team: string,
  access: TeamAccess,
  account: string,
  value: unknown,
  known: number = DATA_VERSION
): Promise<SpaceOpResult> {
  if (
    !isRecord(value) ||
    value.kind !== 'setlist' ||
    typeof value.id !== 'string' ||
    !SETLIST_ID.test(value.id)
  )
    return { status: 'invalid', error: 'Not a setlist or an id' }
  const op = value as unknown as SpaceOp
  if (access.role === 'reader' || access.archived)
    return {
      status: 'forbidden',
      error: 'Only a worship leader or admin can change an active team',
    }
  const base = op.baseVersion
  if (op.op === 'delete') {
    if (base !== undefined && base !== null && (!Number.isInteger(base) || base < 1))
      return { status: 'invalid', error: 'Invalid version' }
    const from = base ?? null
    const result = await query(
      db,
      sql`DELETE FROM setlists WHERE space_id = ${team} AND setlist_id = ${op.id} AND (${from} IS NULL OR version = ${from})
      AND EXISTS (SELECT 1 FROM teams t JOIN churches c ON c.church_id = t.church_id JOIN church_members m ON m.church_id = c.church_id
      WHERE t.space_id = ${team} AND t.ended_at IS NULL AND c.ended_at IS NULL AND m.account_id = ${account} AND ${mayWrite(op.id)})`
    ).run()
    if (result.meta.changes) return { status: 'ok', version: 0 }
    // (already gone, as when a delete is sent again because its answer was lost: there is nothing left that says who led it)
    const there = await query(
      db,
      sql`SELECT 1 AS found FROM setlists WHERE space_id = ${team} AND setlist_id = ${op.id}`
    ).first()
    if (!there) return { status: 'ok', version: 0 }
    if (!(await canStillWrite(db, team, account, op.id)))
      return { status: 'forbidden', error: NOT_ALLOWED }
    return { status: 'conflict', current: await current(db, team, op.id, account) }
  }
  if (op.op !== 'put' || (base !== null && (!Number.isInteger(base) || (base as number) < 1)))
    return { status: 'invalid', error: 'A write needs a base version' }
  let record: ReturnType<typeof parseSetlist>
  let kept: string | null
  try {
    record = parseSetlist(op.record, op.id)
    kept = keptOf(op.record)
  } catch (error) {
    if (error instanceof Invalid) return { status: 'invalid', error: error.message }
    throw error
  }
  if (base !== null && mayLeaveOut('setlist', known))
    record = putBack('setlist', await current(db, team, op.id, account), record, known)
  // A team's leader is chosen from the church's people, but a name in words can be there: it is what a leader with no account
  // becomes when an older team moved into its church (docs/CENTRAL_STORAGE.md), or a visiting one from an email. It is never
  // beside a person: choosing a leader replaces it. An update that says nothing of it leaves it alone
  if (record.leaderId && record.leaderName)
    return { status: 'invalid', error: 'The leader is a person or a name, not both' }
  const saysName = (op.record as Record<string, unknown>).leaderName !== undefined
  const { leader_name, ...columns } = setlistColumns(record, new Date().toISOString())
  const eligible = sql`EXISTS (SELECT 1 FROM teams t JOIN churches c ON c.church_id = t.church_id JOIN church_members m ON m.church_id = c.church_id
    WHERE t.space_id = ${team} AND t.church_id = ${access.church} AND t.ended_at IS NULL AND c.ended_at IS NULL
      AND m.account_id = ${account} AND ${mayWrite(op.id)})`
  const sameLibrary = sql`NOT EXISTS (SELECT 1 FROM json_each(${columns.songs}) s WHERE NOT EXISTS (
    SELECT 1 FROM library_songs ls WHERE ls.library_id = ${access.library} AND ls.song_uuid = json_extract(s.value, '$.songUuid')))`
  const leader = sql`(${record.leaderId} IS NULL
    OR EXISTS (SELECT 1 FROM church_members WHERE church_id = ${access.church} AND account_id = ${record.leaderId} AND role IN ('writer','admin'))
    OR EXISTS (SELECT 1 FROM setlists WHERE space_id = ${team} AND setlist_id = ${op.id} AND leader_id = ${record.leaderId}))`
  const allowed = sql`${eligible} AND ${sameLibrary} AND ${leader}`
  try {
    const result = await query(
      db,
      base === null
        ? insertInto(
            'setlists',
            {
              space_id: team,
              setlist_id: op.id,
              ...columns,
              leader_name,
              unknown: kept,
              version: 1,
            },
            allowed
          )
        : sql`UPDATE setlists SET ${setting({
            ...columns,
            leader_name: sql`CASE WHEN ${saysName ? 1 : 0} THEN ${leader_name} WHEN ${record.leaderId} IS NULL THEN leader_name END`,
            unknown: sql`COALESCE(${kept}, unknown)`,
            version: sql`version + 1`,
          })}
          WHERE space_id = ${team} AND setlist_id = ${op.id} AND version = ${base as number} AND ${allowed}`
    ).run()
    if (result.meta.changes)
      return { status: 'ok', version: base === null ? 1 : (base as number) + 1 }
  } catch (error) {
    /* v8 ignore next -- an unexpected database failure must propagate to the Worker error handler */
    if (!/UNIQUE constraint failed|PRIMARY KEY/i.test(String(error))) throw error
    /* v8 ignore next 2 -- a concurrent membership removal after a uniqueness failure */
    if (!(await canStillWrite(db, team, account, op.id)))
      return { status: 'forbidden', error: NOT_ALLOWED }
    return { status: 'conflict', current: await current(db, team, op.id, account) }
  }
  if (!(await canStillWrite(db, team, account, op.id)))
    return { status: 'forbidden', error: NOT_ALLOWED }
  const existing = await current(db, team, op.id, account)
  if (existing && (base === null || existing.version !== base))
    return { status: 'conflict', current: existing }
  if (!existing && base !== null) return { status: 'missing' }
  // Which it was, said in words that name it: "6 setlists could not be sent" is no help to someone who has to fix one
  const wanted = [...new Set(record.songs.map(song => song.songUuid))]
  const { results: held } = await query(
    db,
    sql`SELECT song_uuid
      FROM library_songs
      WHERE library_id = ${access.library} AND song_uuid IN (SELECT value
      FROM json_each(${JSON.stringify(wanted)}))`
  ).all<{ song_uuid: string }>()
  const have = new Set(held.map(row => row.song_uuid))
  const missing = wanted.filter(uuid => !have.has(uuid))
  const title = record.name
  if (missing.length)
    return {
      status: 'invalid',
      error: `The setlist ${title} has ${missing.length === 1 ? 'a song' : `${missing.length} songs`} that the church library does not have yet (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ', …' : ''})`,
    }
  // (what is left is the leader: a setlist with none cannot fail but by a membership changing in between, and then this is near enough)
  return {
    status: 'invalid',
    error: `The leader of the setlist ${title} is not a worship leader or admin of this church`,
  }
}
