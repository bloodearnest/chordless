/** A device retries the exact save after an interruption. A second device may
 * save during the upload or before the retry. Only committed charts belong in
 * history, even when both devices have the same timestamp. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { modelRequest } from './contract-request.ts'
import { setup } from './library-activity-setup.ts'

const step = fc.record({
  interruption: fc.constantFrom('upload', 'rollback', 'lost reply', 'concurrent save', 'demotion'),
  editBeforeRetry: fc.boolean(),
})
const path = '/api/v2/libraries/lib/songs/s1'

test('retrying an interrupted library save preserves the winning chart and its history', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  // Expected outages are reported by the outer Worker. Their HTTP errors are checked below.
  const report = console.error
  const log = t.mock.method(console, 'error', (...args: unknown[]) => {
    if (!String(args[1]).includes('simulated outage')) report(...args)
  })
  await fc.assert(
    fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 6 }), async steps => {
      const { sql, env, objects, entries, call, hooks, meta } = setup()
      try {
        const bucket = env.SONG_BUCKET
        assert.ok(bucket)
        const put = bucket.put
        const history: { actor: string; chart: string }[] = []
        const save = (actor: string, baseVersion: number | null, chart: string) =>
          call(modelRequest, actor, 'PUT', path, {
            baseVersion,
            song: meta,
            bundle: { format: 1, chordpro: chart, musicxml: null },
          })
        const commit = async (chart: string) => {
          const response = await save('admin', history.length || null, chart)
          assert.equal(response.status, history.length ? 200 : 201)
          history.push({ actor: 'admin', chart })
        }
        const check = async () => {
          const response = await call(modelRequest, 'reader', 'GET', `${path}/bundle`)
          assert.equal(response.status, 200)
          const { song, bundle } = (await response.json()) as {
            song: { version: number }
            bundle: { chordpro: string }
          }
          assert.equal(song.version, history.length)
          assert.equal(bundle.chordpro, history.at(-1)?.chart)
          // Unreferenced objects can remain in R2 after a rollback. No such
          // chart may be exposed by a history entry or replace a previous one.
          const recorded = entries().map(({ version, actor, hash }) => {
            const raw = objects.get(`library/lib/songs/s1/${hash}.json`)
            assert.ok(raw)
            return { version, actor, chart: JSON.parse(raw).chordpro }
          })
          assert.deepEqual(
            recorded,
            history.map((entry, i) => ({ ...entry, version: i + 1 }))
          )
        }
        await commit('initial')
        for (const [i, { interruption, editBeforeRetry }] of steps.entries()) {
          const base = history.length
          const chart = `writer-${i}`
          const send = () => save('writer', base, chart)
          if (interruption === 'upload') {
            bucket.put = async () => {
              throw new Error('simulated outage before R2 upload')
            }
          } else if (interruption === 'rollback') {
            // Fail after the conditional song update, inside the same Cloudflare D1 batch.
            sql.exec(
              "CREATE TEMP TRIGGER fail_history BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT, 'simulated outage writing history'); END"
            )
          } else if (interruption === 'concurrent save') {
            hooks.onPut = async () => {
              hooks.onPut = undefined
              await commit(`concurrent-${i}`)
            }
          } else if (interruption === 'demotion') {
            hooks.onPut = () =>
              sql.exec("UPDATE church_members SET role='reader' WHERE account_id='writer'")
          }
          const loggedBefore = log.mock.callCount()
          const first = await send()
          bucket.put = put
          hooks.onPut = undefined
          sql.exec('DROP TRIGGER IF EXISTS fail_history')
          if (interruption === 'lost reply') {
            assert.equal(first.status, 200)
            history.push({ actor: 'writer', chart })
          } else if (interruption === 'upload' || interruption === 'rollback') {
            assert.equal(first.status, 500)
            assert.equal(log.mock.callCount(), loggedBefore + 1)
            assert.match(String(log.mock.calls[loggedBefore].arguments[1]), /simulated outage/)
            assert.deepEqual(await first.json(), {
              error: 'Internal server error',
              message: 'Internal server error',
            })
            assert.equal(first.headers.get('Cache-Control'), 'private, no-store')
          } else assert.equal(first.status, 409)
          await check()
          if (editBeforeRetry) await commit(`between-${i}`)
          if (interruption === 'demotion') {
            assert.equal((await send()).status, 403)
            sql.exec("UPDATE church_members SET role='writer' WHERE account_id='writer'")
          }
          const retry = await send()
          if (base === history.length) {
            assert.equal(retry.status, 200)
            history.push({ actor: 'writer', chart })
          } else {
            assert.equal(retry.status, 409)
            assert.equal(
              ((await retry.json()) as { current: { version: number } }).current.version,
              history.length
            )
          }
          await check()
        }
      } finally {
        sql.close()
      }
    }),
    {
      seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261222),
      numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 60),
    }
  )
})
