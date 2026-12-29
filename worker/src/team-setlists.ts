/** Church team setlists: the same versioned changes used by the offline sync engine. */
import { DATA_VERSION } from '../../src/js/data-version.ts'
import type { SpaceOp, SpaceOpResult, SpaceSetlist } from '../../src/js/space-data-types.ts'
import type { ChurchRequest } from './church-api.ts'
import type { D1Db } from './d1.ts'
import { isRecord, Refusal } from './http.ts'
import { withKept } from './kept-fields.ts'
import { SETLIST_ID } from './personal-contract.ts'
import { mayLeaveOut, putBack } from './put-back.ts'
import { setlistSnapshot } from './setlist-account.ts'
import { writeSetlistBatch } from './setlist-batch.ts'
import { Invalid, keptOf, parseSetlist } from './space-data.ts'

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
    songs: JSON.parse(row.songs),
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
  const row = await db
    .prepare(`SELECT s.* FROM setlists s JOIN teams t ON t.space_id = s.space_id
      JOIN churches c ON c.church_id = t.church_id JOIN church_members m ON m.church_id = c.church_id
      WHERE s.space_id = ? AND s.setlist_id = ? AND m.account_id = ? AND c.ended_at IS NULL`)
    .bind(team, id, account)
    .first<SetlistRow>()
  return row ? fromRow(row) : null
}

/**
 * Who may write a team's setlist (docs/PERSONAL_LAYER.md, "Who controls a setlist"), as a condition on `teams t` and
 * `church_members m` with one value to bind, the setlist's id: an admin of the church, a worship leader who is on the team
 * (`followed_teams` is who is on it), or the worship leader who leads the setlist as it is stored
 */
const MAY_WRITE = `(m.role = 'admin' OR (m.role = 'writer' AND (
  EXISTS (SELECT 1 FROM followed_teams f WHERE f.space_id = t.space_id AND f.account_id = m.account_id)
  OR EXISTS (SELECT 1 FROM setlists led WHERE led.space_id = t.space_id AND led.setlist_id = ? AND led.leader_id = m.account_id))))`

const NOT_ALLOWED =
  'Only an admin, the leader of the setlist or a worship leader on the team can change it'

async function canStillWrite(
  db: D1Db,
  team: string,
  account: string,
  setlist: string
): Promise<boolean> {
  const row = await db
    .prepare(`SELECT 1 AS allowed FROM teams t JOIN churches c ON c.church_id = t.church_id
    JOIN church_members m ON m.church_id = c.church_id WHERE t.space_id = ? AND t.ended_at IS NULL
    AND c.ended_at IS NULL AND m.account_id = ? AND ${MAY_WRITE}`)
    .bind(team, account, setlist)
    .first()
  return Boolean(row)
}

/** Every request verifies active church membership; the write repeats the check atomically. */
export async function teamSetlists(
  { request, db, identity, env, params: { teamId: team } }: ChurchRequest,
  resource?: 'data' | 'batch'
) {
  const access = await db
    .prepare(`SELECT c.church_id AS church, l.library_id AS library, m.role, t.ended_at AS archived
      FROM teams t JOIN churches c ON c.church_id = t.church_id
      JOIN libraries l ON l.church_id = c.church_id JOIN church_members m ON m.church_id = c.church_id
      WHERE t.space_id = ? AND m.account_id = ? AND c.ended_at IS NULL`)
    .bind(team, identity.sub)
    .first<TeamAccess>()
  if (!access) throw new Refusal(404, 'No such team')
  if (resource === 'data') {
    const { results } = await db
      .prepare('SELECT * FROM setlists WHERE space_id = ? ORDER BY date, setlist_id')
      .bind(team)
      .all<SetlistRow>()
    const people = await db
      .prepare(`SELECT a.account_id AS id, a.name, a.created_at, m.joined_at, m.role
        FROM accounts a LEFT JOIN church_members m ON m.account_id = a.account_id AND m.church_id = ?
        WHERE m.account_id IS NOT NULL OR a.account_id IN (SELECT leader_id FROM setlists WHERE space_id = ? AND leader_id IS NOT NULL)
        ORDER BY a.account_id`)
      .bind(access.church, team)
      .all<{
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
    const result = await db
      .prepare(`DELETE FROM setlists WHERE space_id = ? AND setlist_id = ? AND (? IS NULL OR version = ?)
      AND EXISTS (SELECT 1 FROM teams t JOIN churches c ON c.church_id = t.church_id JOIN church_members m ON m.church_id = c.church_id
      WHERE t.space_id = ? AND t.ended_at IS NULL AND c.ended_at IS NULL AND m.account_id = ? AND ${MAY_WRITE})`)
      .bind(team, op.id, base ?? null, base ?? null, team, account, op.id)
      .run()
    if (result.meta.changes) return { status: 'ok', version: 0 }
    // (already gone, as when a delete is sent again because its answer was lost: there is nothing left that says who led it)
    const there = await db
      .prepare('SELECT 1 AS found FROM setlists WHERE space_id = ? AND setlist_id = ?')
      .bind(team, op.id)
      .first()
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
  const songs = JSON.stringify(record.songs)
  const values = [
    record.date,
    record.time,
    record.type,
    record.name,
    record.leaderId,
    record.createdBy,
    record.createdAt,
    JSON.stringify(record.body),
    songs,
  ]
  const now = new Date().toISOString()
  const eligible = `EXISTS (SELECT 1 FROM teams t JOIN churches c ON c.church_id = t.church_id JOIN church_members m ON m.church_id = c.church_id
    WHERE t.space_id = ? AND t.church_id = ? AND t.ended_at IS NULL AND c.ended_at IS NULL AND m.account_id = ? AND ${MAY_WRITE})`
  const sameLibrary = `NOT EXISTS (SELECT 1 FROM json_each(?) s WHERE NOT EXISTS (SELECT 1 FROM library_songs ls WHERE ls.library_id = ? AND ls.song_uuid = json_extract(s.value, '$.songUuid')))`
  const leader = `(? IS NULL OR EXISTS (SELECT 1 FROM church_members WHERE church_id = ? AND account_id = ? AND role IN ('writer','admin')) OR EXISTS (SELECT 1 FROM setlists WHERE space_id = ? AND setlist_id = ? AND leader_id = ?))`
  try {
    const result =
      base === null
        ? await db
            .prepare(`INSERT INTO setlists (space_id, setlist_id, date, time, type, name, leader_id, leader_name, created_by, created_at, body, songs, unknown, version, modified_at)
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ? WHERE ${eligible} AND ${sameLibrary} AND ${leader}`)
            .bind(
              team,
              op.id,
              ...values.slice(0, 5),
              record.leaderName ?? null,
              ...values.slice(5),
              kept,
              now,
              team,
              access.church,
              account,
              op.id,
              songs,
              access.library,
              record.leaderId,
              access.church,
              record.leaderId,
              team,
              op.id,
              record.leaderId
            )
            .run()
        : await db
            .prepare(`UPDATE setlists SET date = ?, time = ?, type = ?, name = ?, leader_id = ?, created_by = ?, created_at = ?, body = ?, songs = ?, unknown = COALESCE(?, unknown), version = version + 1, modified_at = ?, leader_name = CASE WHEN ? THEN ? WHEN ? IS NULL THEN leader_name END
          WHERE space_id = ? AND setlist_id = ? AND version = ? AND ${eligible} AND ${sameLibrary} AND ${leader}`)
            .bind(
              ...values,
              kept,
              now,
              saysName ? 1 : 0,
              record.leaderName ?? null,
              record.leaderId,
              team,
              op.id,
              base,
              team,
              access.church,
              account,
              op.id,
              songs,
              access.library,
              record.leaderId,
              access.church,
              record.leaderId,
              team,
              op.id,
              record.leaderId
            )
            .run()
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
  const { results: held } = await db
    .prepare(
      `SELECT song_uuid FROM library_songs WHERE library_id = ? AND song_uuid IN (SELECT value FROM json_each(?))`
    )
    .bind(access.library, JSON.stringify(wanted))
    .all<{ song_uuid: string }>()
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
