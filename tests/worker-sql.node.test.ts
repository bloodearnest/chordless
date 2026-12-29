/**
 * SQL with its values written where they are used (worker/src/sql.ts), on pieces nested in any way and values that hold anything: there is a
 * question mark for each value, in the values' order, and a value never becomes part of the text. What D1 makes of it is asked of SQLite,
 * with D1's limits.
 *
 * Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/worker-sql.node.test.ts
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import fc from 'fast-check'
import { insertInto, query, Sql, type SqlValue, setting, sql } from '../worker/src/sql.ts'
import { d1Db } from './d1-db.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 1000),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261229),
}

/** Text that would be trouble if it were ever part of a statement, and any other */
const text = fc.oneof(
  fc.constantFrom(
    '?',
    "'",
    "'; DROP TABLE teams; --",
    '$' + '{x}',
    '?1',
    ':name',
    '',
    '\\',
    '"',
    '`'
  ),
  // (SQLite keeps no lone surrogate as it was given, and a NUL ends what it says a text is)
  fc.string({ unit: 'binary' }).filter(each => !/\p{Surrogate}/u.test(each) && !each.includes('\0'))
)
const value: fc.Arbitrary<SqlValue> = fc.oneof(
  text,
  fc.integer(),
  fc.double({ noNaN: true, noDefaultInfinity: true }).filter(each => !Object.is(each, -0)),
  fc.constant(null)
)

/** A template: its text, and what is in each hole of it, a value or another template */
type Tree = { parts: string[]; holes: (SqlValue | Tree)[] }
const isTree = (hole: SqlValue | Tree): hole is Tree =>
  typeof hole === 'object' && hole !== null && 'parts' in hole
const words = fc.constantFrom('SELECT ', ' AND ', ' = ', '(', ')', ' x ', '', "'literal'", '\n')
const { tree } = fc.letrec<{ tree: Tree }>(tie => ({
  tree: fc
    .array(fc.oneof({ maxDepth: 4 }, value, tie('tree') as fc.Arbitrary<Tree>), { maxLength: 5 })
    .chain(holes =>
      fc
        .array(words, { minLength: holes.length + 1, maxLength: holes.length + 1 })
        .map(parts => ({ parts, holes }))
    ),
}))

/** Call `sql` as a template of these parts does */
const tag = (parts: string[], holes: (SqlValue | Sql)[]) =>
  sql(Object.assign([...parts], { raw: parts }) as unknown as TemplateStringsArray, ...holes)
const made = ({ parts, holes }: Tree): Sql =>
  tag(
    parts,
    holes.map(hole => (isTree(hole) ? made(hole) : hole))
  )
/** The values of a tree as it is read from the start to the end, and its text with `|` where each is */
const valuesOf = (from: Tree): SqlValue[] =>
  from.holes.flatMap(hole => (isTree(hole) ? valuesOf(hole) : [hole]))
const read = ({ parts, holes }: Tree): string =>
  parts.map((part, at) => part + (at in holes ? (isTree(holes[at]) ? read(holes[at]) : '|') : '')).join('') // biome-ignore format: one line

describe('SQL with its values where they are used', () => {
  test('has a question mark for each value, in their order, however the pieces are nested', () => {
    fc.assert(
      fc.property(tree, from => {
        const { sql: text, values } = made(from)
        assert.deepEqual(values, valuesOf(from))
        assert.equal(text, read(from).replaceAll('|', '?'))
      }),
      params
    )
  })

  test('has the same text whatever its values hold', () => {
    const others = fc.tuple(tree, fc.array(value, { minLength: 1, maxLength: 8 }))
    fc.assert(
      fc.property(others, ([from, values]) => {
        let at = 0
        const again = ({ parts, holes }: Tree): Tree => ({
          parts,
          holes: holes.map(hole => (isTree(hole) ? again(hole) : values[at++ % values.length])),
        })
        assert.equal(made(again(from)).sql, made(from).sql)
      }),
      params
    )
  })

  test('gives the database each value as it is', async () => {
    const { db } = d1Db()
    await fc.assert(
      fc.asyncProperty(fc.array(value, { minLength: 1, maxLength: 20 }), async values => {
        const row = values.reduce<Sql>(
          (all, each, at) => (at ? sql`${all}, ${each}` : sql`SELECT ${each}`),
          sql``
        )
        const named = await query(db, sql`SELECT * FROM (${row})`).first<Record<string, SqlValue>>()
        // (SQLite gives a column with no name one of its own, in their order)
        assert.deepEqual(Object.values(named ?? {}), values)
      }),
      { ...params, numRuns: Math.min(params.numRuns, 300) }
    )
  })

  test('refuses a question mark in the text, and a value that is not there', () => {
    assert.throws(() => sql`SELECT * FROM teams WHERE space_id = ?`, /where it is used/)
    const missing = undefined as unknown as string
    assert.throws(() => sql`SELECT ${'a'}, ${missing}`, /No value 2 for: SELECT …, …/)
  })

  test('takes only what `sql` made for a piece of SQL', () => {
    assert.equal(Sql.is(sql`SELECT 1`), true)
    for (const other of ['SELECT 1', null, 1, { sql: 'SELECT 1', values: [] }])
      assert.equal(Sql.is(other), false)
  })
})

describe('a row to insert', () => {
  const row = fc.dictionary(fc.stringMatching(/^[a-z][a-z0-9_]{0,8}$/), value, {
    minKeys: 1,
    maxKeys: 12,
    noNullPrototype: true,
  })

  test('has each value beside its column', () => {
    fc.assert(
      fc.property(row, from => {
        const { sql: text, values } = insertInto('things', from)
        const columns = /^INSERT INTO things \((.*)\) VALUES \((.*)\)$/.exec(text)
        assert.ok(columns)
        assert.equal(columns[2].split(', ').length, values.length)
        assert.deepEqual(
          columns[1].split(', ').map((name, at) => [name, values[at]]),
          Object.entries(from)
        )
      }),
      params
    )
  })

  test('is put in as it is, and only where a condition holds', async () => {
    const { db, sql: raw } = d1Db()
    raw.exec('CREATE TABLE things (id INTEGER, name TEXT, note TEXT) STRICT')
    await fc.assert(
      fc.asyncProperty(
        fc.record(
          { id: fc.integer(), name: text, note: fc.option(text) },
          { noNullPrototype: true }
        ),
        fc.boolean(),
        async (thing, holds) => {
          raw.exec('DELETE FROM things')
          await query(db, insertInto('things', thing, sql`${holds ? 1 : 0} = 1`)).run()
          const { results } = await query(db, sql`SELECT * FROM things`).all()
          assert.deepEqual(results, holds ? [thing] : [])
          await query(db, insertInto('things', thing)).run()
          const all = await query(db, sql`SELECT * FROM things WHERE name = ${thing.name}`).all()
          assert.equal(all.results.length, holds ? 2 : 1)
        }
      ),
      { ...params, numRuns: Math.min(params.numRuns, 300) }
    )
  })

  test('is changed with each value beside its column, and the rest of it left', async () => {
    const { db, sql: raw } = d1Db()
    raw.exec('CREATE TABLE things (id INTEGER, name TEXT, note TEXT) STRICT')
    const was = { id: 1, name: 'one', note: 'two' }
    const change = fc.record({ name: text, note: fc.option(text) }, { requiredKeys: [], noNullPrototype: true }) // biome-ignore format: one line
    await fc.assert(
      fc.asyncProperty(change, async to => {
        fc.pre(Object.keys(to).length > 0)
        raw.exec(
          "DELETE FROM things; INSERT INTO things VALUES (1, 'one', 'two'), (2, 'one', 'two')"
        )
        await query(db, sql`UPDATE things SET ${setting(to)} WHERE id = ${1}`).run()
        const { results } = await query(db, sql`SELECT * FROM things ORDER BY id`).all()
        assert.deepEqual(results, [
          { ...was, ...to },
          { ...was, id: 2 },
        ])
      }),
      { ...params, numRuns: Math.min(params.numRuns, 300) }
    )
  })

  test('can be changed by what SQL works out, with the values of that in their place', async () => {
    const { db, sql: raw } = d1Db()
    raw.exec('CREATE TABLE things (id INTEGER, name TEXT, note TEXT) STRICT')
    await fc.assert(
      fc.asyncProperty(text, fc.option(text), fc.nat(1000), async (name, note, more) => {
        raw.exec("DELETE FROM things; INSERT INTO things VALUES (1, 'one', 'two')")
        const to = {
          id: sql`id + ${more}`,
          name,
          note: sql`COALESCE(${note}, note)`,
        }
        await query(db, sql`UPDATE things SET ${setting(to)} WHERE name = ${'one'}`).run()
        const thing = await query(db, sql`SELECT * FROM things`).first()
        assert.deepEqual(thing, { id: 1 + more, name, note: note ?? 'two' })
      }),
      { ...params, numRuns: Math.min(params.numRuns, 300) }
    )
  })

  test('has no name but a plain one, as a name becomes part of the text', () => {
    for (const bad of ['a; DROP TABLE teams', 'A', '1a', 'a b', '', 'a"'])
      for (const make of [() => insertInto('things', { [bad]: 1 }), () => setting({ [bad]: 1 })])
        assert.throws(make, /Not a name/)
    assert.throws(() => insertInto('things)', { a: 1 }), /Not a name/)
  })
})
