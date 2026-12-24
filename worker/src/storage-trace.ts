/** One request's binding calls, accumulated on its HTTP span. No SQL, keys or bodies. */
import type { D1Db, D1Result, D1Statement } from './d1.ts'
import type { Env, SongBucket } from './env.ts'

export function storageBindings<T extends Env>(env: T, totals: Record<string, number>): T {
  function add(key: string, value: number | undefined) {
    if (value !== undefined) totals[key] = (totals[key] ?? 0) + value
  }

  // Sum call times, including failed calls. Concurrent waits can overlap.
  async function timed<R>(service: 'd1' | 'r2', call: () => Promise<R>) {
    const start = performance.now()
    try {
      return await call()
    } finally {
      add(`chordless.${service}.duration_ms`, performance.now() - start)
    }
  }

  function d1(db: D1Db): D1Db {
    function rows<R extends D1Result>(result: R) {
      add('chordless.d1.rows_read', result.meta.rows_read)
      add('chordless.d1.rows_written', result.meta.rows_written)
      return result
    }

    // Batch needs the original binding's statements, including the result of bind().
    const originals = new WeakMap<D1Statement, D1Statement>()
    function wrap(raw: D1Statement): D1Statement {
      const statement: D1Statement = {
        bind: (...values) => wrap(raw.bind(...values)),
        run() {
          add('chordless.d1.queries', 1)
          return timed('d1', () => raw.run()).then(rows)
        },
        all<T>() {
          add('chordless.d1.queries', 1)
          return timed('d1', () => raw.all<T>()).then(rows)
        },
        first<T>() {
          // first() returns only the row. Keep that fast path even without metadata.
          add('chordless.d1.queries', 1)
          return timed('d1', () => raw.first<T>())
        },
      }
      originals.set(statement, raw)
      return statement
    }
    return {
      prepare: sql => wrap(db.prepare(sql)),
      async batch(statements) {
        add('chordless.d1.queries', statements.length)
        const raw = statements.map(s => originals.get(s) ?? s)
        const results = await timed('d1', () => db.batch(raw))
        results.forEach(rows)
        return results
      },
    }
  }

  function r2(bucket: SongBucket): SongBucket {
    return {
      async get(key) {
        add('chordless.r2.gets', 1)
        const object = await timed('r2', () => bucket.get(key))
        add('chordless.r2.bytes_read', object?.size)
        return object
      },
      async put(key, value, options) {
        add('chordless.r2.puts', 1)
        const object = await timed('r2', () => bucket.put(key, value, options))
        add('chordless.r2.bytes_written', object?.size)
        return object
      },
      list(options) {
        add('chordless.r2.lists', 1)
        return timed('r2', () => bucket.list(options))
      },
      delete(keys) {
        add('chordless.r2.deletes', 1)
        return timed('r2', () => bucket.delete(keys))
      },
    }
  }

  return {
    ...env,
    DB: env.DB && d1(env.DB),
    SONG_BUCKET: env.SONG_BUCKET && r2(env.SONG_BUCKET),
  }
}
