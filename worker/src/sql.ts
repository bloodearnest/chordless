/**
 * SQL with its values written where they are used (docs/SCHEMA_RULES.md, "SQL in the Worker"):
 *
 *   query(db, sql`UPDATE teams SET name = ${name} WHERE space_id = ${team} AND ${isAdmin(church, account)}`).run()
 *
 * D1 binds by position only, and has no named parameters. Here nobody counts: the question marks and the list of values are made together. A
 * value is always bound, and never becomes part of the text, so it can hold anything. A piece of SQL made with `sql` can be used in another,
 * and takes its own values with it.
 */
import type { D1Db, D1Statement } from './d1.ts'

/** What D1 stores. Not `undefined`, which it refuses, nor a boolean, which SQLite has none of: `flag ? 1 : 0` */
export type SqlValue = string | number | null | ArrayBuffer

/** A piece of SQL, and the values of its question marks in their order. Made by `sql`, so a plain string is not taken for one */
export class Sql {
  readonly sql: string
  readonly values: readonly SqlValue[]
  readonly #made = true

  constructor(sql: string, values: readonly SqlValue[]) {
    this.sql = sql
    this.values = values
  }

  /** (a class with a private field is not the same as an object that looks like it, which is what keeps a string made by hand out) */
  static is(value: unknown): value is Sql {
    return typeof value === 'object' && value !== null && #made in value
  }
}

export function sql(text: TemplateStringsArray, ...holes: (SqlValue | Sql)[]): Sql {
  if (text.some(part => part.includes('?')))
    throw new Error('Write the value where it is used, and not a question mark')
  let made = text[0]
  const values: SqlValue[] = []
  for (const [at, hole] of holes.entries()) {
    if (hole === undefined) throw new Error(`No value ${at + 1} for: ${text.join('…')}`)
    if (Sql.is(hole)) {
      made += hole.sql
      values.push(...hole.values)
    } else {
      made += '?'
      values.push(hole)
    }
    made += text[at + 1]
  }
  return new Sql(made, values)
}

const NAME = /^[a-z][a-z0-9_]*$/

/** A row to insert, each value beside the name of its column; with `where`, only if that holds */
export function insertInto(table: string, row: Record<string, SqlValue>, where?: Sql): Sql {
  const columns = Object.keys(row)
  // (names cannot be bound: they are the code's own, and these are the only ones that become part of the text)
  for (const name of [table, ...columns])
    if (!NAME.test(name)) throw new Error(`Not a name: ${name}`)
  const list = listOf(Object.values(row))
  const into = new Sql(`INSERT INTO ${table} (${columns.join(', ')})`, [])
  return where ? sql`${into} SELECT ${list} WHERE ${where}` : sql`${into} VALUES (${list})`
}

/** Values for `IN (…)`. D1 binds at most 100 in a statement, so a list that may be long goes as JSON, to `json_each` */
export const listOf = (values: readonly SqlValue[]): Sql =>
  new Sql(values.map(() => '?').join(', '), values)

/** What an UPDATE sets, each value beside the name of its column: a value, or SQL that works it out (`version: sql\`version + 1\``) */
export function setting(row: Record<string, SqlValue | Sql>): Sql {
  const sets = Object.entries(row).map(([name, value]) => {
    if (!NAME.test(name)) throw new Error(`Not a name: ${name}`)
    const { sql: text, values } = sql`${value}`
    return new Sql(`${name} = ${text}`, values)
  })
  return new Sql(
    sets.map(each => each.sql).join(', '),
    sets.flatMap(each => each.values)
  )
}

/** The statement, to run or to put in a batch */
export const query = (db: D1Db, { sql: text, values }: Sql): D1Statement =>
  values.length ? db.prepare(text).bind(...values) : db.prepare(text)
