/**
 * What `just clone-church` copies (docs/BACKUP.md, "Trying the data locally"), apart from talking to the local Worker's
 * database and bucket, so that it is tested: from a backup's Cloudflare D1 dump, the rows of one church and the people in it,
 * in the order they can be written, and the prefixes of its library's files in the bucket.
 *
 * It leaves out everything that is a secret or that belongs to a session rather than to the church: sessions and login codes,
 * the Drive credentials of accounts and teams (`account_drive`, `team_credentials`), shares, and a member's
 * own overlays and personal library. A clone holds the people's names and emails, so it is only ever written to the local
 * database of this computer, never to the remote one.
 */
import type { DatabaseSync } from 'node:sqlite'

export type Row = Record<string, string | number | null | Uint8Array>

export interface Table {
  table: string
  /** The columns of its primary key: a row with the same key is updated, not replaced (a replace deletes the old row, and what refers to it with it) */
  keys: string[]
  rows: Row[]
}

export interface Clone {
  church: { churchId: string; name: string }
  tables: Table[]
  /** The prefixes in the bucket that hold the church's library's files */
  prefixes: string[]
}

const all = (sql: DatabaseSync, text: string, ...values: string[]): Row[] =>
  sql.prepare(text).all(...values) as Row[]

const marks = (values: unknown[]) => values.map(() => '?').join(', ')

/** The churches of a dump, to choose from */
export function churchesOf(sql: DatabaseSync): { churchId: string; name: string }[] {
  return all(sql, 'SELECT church_id, name FROM churches ORDER BY name').map(row => ({
    churchId: String(row.church_id),
    name: String(row.name),
  }))
}

/** The church a name or id asks for: its id, exactly, or the only one whose name has it (any case); with none asked, the only church */
export function chooseChurch(
  churches: { churchId: string; name: string }[],
  asked: string | undefined
): { churchId: string; name: string } {
  if (!asked) {
    if (churches.length === 1) return churches[0]
    throw new Error(
      `Which church? ${churches.map(each => `${each.name} (${each.churchId})`).join(', ')}`
    )
  }
  const exact = churches.find(each => each.churchId === asked)
  if (exact) return exact
  const named = churches.filter(each => each.name.toLowerCase().includes(asked.toLowerCase()))
  if (named.length === 1) return named[0]
  throw new Error(
    named.length
      ? `More than one church is called like that: ${named.map(each => `${each.name} (${each.churchId})`).join(', ')}`
      : `No church is called ${asked}`
  )
}

/** The rows of one church and its people, from a dump loaded into `sql` (the order is the one they can be written in) */
export function cloneOf(sql: DatabaseSync, churchId: string): Clone {
  const church = all(sql, 'SELECT church_id, name FROM churches WHERE church_id = ?', churchId)[0]
  if (!church) throw new Error(`No church ${churchId}`)
  const libraries = all(sql, 'SELECT * FROM libraries WHERE church_id = ?', churchId)
  const libraryIds = libraries.map(row => String(row.library_id))
  const teams = all(sql, 'SELECT * FROM teams WHERE church_id = ?', churchId)
  const teamIds = teams.map(row => String(row.space_id))
  const members = all(sql, 'SELECT * FROM church_members WHERE church_id = ?', churchId)
  const teamMembers = teamIds.length
    ? all(sql, `SELECT * FROM team_members WHERE space_id IN (${marks(teamIds)})`, ...teamIds)
    : []
  const accountIds = [
    ...new Set([
      ...members.map(row => String(row.account_id)),
      ...teamMembers.map(row => String(row.account_id)),
      ...teams.flatMap(row => (row.owner_account_id ? [String(row.owner_account_id)] : [])),
    ]),
  ]
  const byAccount = (table: string) =>
    accountIds.length
      ? all(sql, `SELECT * FROM ${table} WHERE account_id IN (${marks(accountIds)})`, ...accountIds)
      : []
  const byTeam = (table: string) =>
    teamIds.length
      ? all(sql, `SELECT * FROM ${table} WHERE space_id IN (${marks(teamIds)})`, ...teamIds)
      : []
  const bySongs = libraryIds.length
    ? all(
        sql,
        `SELECT * FROM library_songs WHERE library_id IN (${marks(libraryIds)})`,
        ...libraryIds
      )
    : []
  const follows = byAccount('followed_teams').filter(row => teamIds.includes(String(row.space_id)))

  const keysOf = (table: string) =>
    (sql.prepare(`PRAGMA table_info(${table})`).all() as { name: string; pk: number }[])
      .filter(column => column.pk > 0)
      .sort((a, b) => a.pk - b.pk)
      .map(column => column.name)
  const withKeys = (tables: Omit<Table, 'keys'>[]): Table[] =>
    tables.map(each => ({ ...each, keys: keysOf(each.table) }))

  return {
    church: { churchId: String(church.church_id), name: String(church.name) },
    tables: withKeys([
      { table: 'accounts', rows: byAccount('accounts') },
      { table: 'account_emails', rows: byAccount('account_emails') },
      { table: 'account_identities', rows: byAccount('account_identities') },
      { table: 'churches', rows: all(sql, 'SELECT * FROM churches WHERE church_id = ?', churchId) },
      { table: 'libraries', rows: libraries },
      { table: 'library_songs', rows: bySongs },
      { table: 'teams', rows: teams },
      { table: 'church_members', rows: members },
      { table: 'team_members', rows: teamMembers },
      { table: 'team_invites', rows: byTeam('team_invites') },
      { table: 'team_events', rows: byTeam('team_events') },
      { table: 'followed_teams', rows: follows },
      { table: 'setlists', rows: byTeam('setlists') },
    ]),
    prefixes: libraryIds.map(id => `library/${id}/`),
  }
}

/** The statement that writes a row: a new one, or the one with the same key brought up to date, so a clone can be made again */
export function insertOf({
  table,
  keys,
  rows,
}: Table): { sql: string; values: Row[keyof Row][] }[] {
  return rows.map(row => {
    const columns = Object.keys(row)
    const others = columns.filter(column => !keys.includes(column))
    const conflict = others.length
      ? `DO UPDATE SET ${others.map(column => `${column} = excluded.${column}`).join(', ')}`
      : 'DO NOTHING'
    return {
      sql: `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${marks(columns)}) ON CONFLICT (${keys.join(', ')}) ${conflict}`,
      values: columns.map(column => row[column]),
    }
  })
}

/** How many ids a statement that clears names (D1 binds at most 100 values to one) */
const CLEAR_AT_A_TIME = 90

/**
 * What is cleared first: the rows whose version may only move up by one (a setlist, a library's song), which cannot be written
 * over with the backup's. They hold nothing that refers to them, so nothing goes with them. A setlist is cleared by its team (a
 * clone made before) and by its id: a Personal space that was moved to the local server holds copies of the same setlists
 * under the same ids, and the clone's are the ones wanted.
 */
export function clearOf(clone: Clone): { sql: string; values: string[] }[] {
  const column = (table: string, name: string) => [
    ...new Set(clone.tables.find(each => each.table === table)?.rows.map(row => String(row[name]))),
  ]
  // (a statement may bind only 100 values on D1: a few at a time)
  const clearing = (table: string, name: string, ids: string[]) =>
    Array.from({ length: Math.ceil(ids.length / CLEAR_AT_A_TIME) }, (_, at) => {
      const some = ids.slice(at * CLEAR_AT_A_TIME, (at + 1) * CLEAR_AT_A_TIME)
      return { sql: `DELETE FROM ${table} WHERE ${name} IN (${marks(some)})`, values: some }
    })
  return [
    ...clearing('setlists', 'space_id', column('teams', 'space_id')),
    ...clearing('setlists', 'setlist_id', column('setlists', 'setlist_id')),
    ...clearing('library_songs', 'library_id', column('libraries', 'library_id')),
  ]
}
