/**
 * Cloudflare D1 for a test (worker/src/d1.ts): its shape over a SQLite of our own (node:sqlite), with
 * the migrations in migrations/ applied in order, as they stand. So the SQL and the schema of the
 * team spaces and the register of teams are tested together.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { D1Db, D1Result, D1Statement } from '../worker/src/d1.ts'

const MIGRATIONS = new URL('../migrations/', import.meta.url)

/**
 * Cloudflare D1's limits (https://developers.cloudflare.com/d1/platform/limits/), set on the SQLite that stands in for it. SQLite
 * allows far more (a LIKE or GLOB pattern of any length, 32766 bound parameters), so SQL that D1 refuses ran in every test and
 * failed only in production: migration 0034's 94-byte GLOB made every library song write a 500 (0035). A limit is checked when a
 * statement runs, so a migration's pattern is caught by a test that writes to its table.
 */
export const D1_LIMITS = {
  column: 100,
  length: 2_000_000,
  sqlLength: 100_000,
  variableNumber: 100,
  compoundSelect: 5,
  functionArg: 127,
  likePatternLength: 50,
}

/** An empty SQLite database with D1's limits: for every test that stands one in for D1 */
export function d1Sqlite(): DatabaseSync {
  const sql = new DatabaseSync(':memory:', { limits: D1_LIMITS })
  // (a Node that has no `limits` option ignores it, and the tests would pass what D1 refuses: mise.toml pins one that has it)
  if (sql.limits?.likePatternLength !== D1_LIMITS.likePatternLength)
    throw new Error(
      "This Node's node:sqlite does not apply D1's limits: run under the Node of mise.toml"
    )
  return sql
}

// Migrate once per test process. Snapshot before any fixture writes, then give each
// test its own connection and copy, including when two fixtures are open at once.
let migrated: Uint8Array | undefined

/** A fresh copy of the Cloudflare D1 database. `fail(true)` simulates an outage. */
export function d1Db(): { db: D1Db; sql: DatabaseSync; fail(on: boolean): void } {
  const sql = d1Sqlite()
  if (migrated) sql.deserialize(migrated)
  else {
    for (const file of readdirSync(MIGRATIONS).sort()) {
      sql.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8'))
    }
    migrated = sql.serialize()
  }
  let failing = false

  class Statement implements D1Statement {
    text: string
    values: SQLInputValue[] = []
    constructor(text: string) {
      this.text = text
    }
    bind(...values: unknown[]) {
      this.values = values as SQLInputValue[]
      return this
    }
    #check() {
      if (failing) throw new Error('D1 is down')
    }
    execute<T>(): D1Result<T> {
      this.#check()
      const statement = sql.prepare(this.text)
      if (statement.columns().length > 0) {
        const results = statement.all(...this.values).map(row => ({ ...row })) as T[]
        return { results, meta: { changes: 0 } }
      }
      const { changes } = statement.run(...this.values)
      return { results: [], meta: { changes: Number(changes) } }
    }
    async run() {
      return this.execute()
    }
    async all<T>() {
      return this.execute<T>()
    }
    async first<T>() {
      return (this.execute<T>().results[0] as T | undefined) ?? null
    }
  }

  const db: D1Db = {
    prepare: text => new Statement(text),
    async batch(statements) {
      if (failing) throw new Error('D1 is down')
      sql.exec('BEGIN')
      try {
        const answers = (statements as Statement[]).map(each => each.execute())
        sql.exec('COMMIT')
        return answers
      } catch (error) {
        sql.exec('ROLLBACK')
        throw error
      }
    },
  }
  return { db, sql, fail: on => (failing = on) }
}
