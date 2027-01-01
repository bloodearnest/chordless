/** The keys a song goes through (src/js/chart/key-changes.ts; docs/KEY_CHANGES.md) */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { changesKey, keysOf, stepBetween } from '../src/js/chart/key-changes.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import { transposeSong } from '../src/js/chart/transpose.ts'

const KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const anyKey = fc.constantFrom(...KEYS)
/** A chart in this key, with a section for each of these: the key it changes to there, or none */
const chartOf = (key: string, changes: (string | null)[]) =>
  new ChordProParser().parse(
    [
      '{title: Song}',
      `{key: ${key}}`,
      ...changes.map(
        (to, i) => `{comment: Verse ${i + 1}}${to ? ` {keychange: ${to}}` : ''}\n[${key}]la la`
      ),
    ].join('\n')
  )

test('a song in one key has that one, and one with no key has none', () => {
  assert.deepEqual(keysOf(chartOf('C', [null, null])), ['C'])
  assert.deepEqual(keysOf({ sections: [], metadata: {} }), [])
  assert.equal(changesKey(chartOf('C', [null, 'C'])), false)
  assert.equal(changesKey(null), false)
  assert.equal(changesKey(undefined), false)
})

test('the keys are in the order the chart has them, back to the first one too', () => {
  assert.deepEqual(keysOf(chartOf('C', [null, 'D', null, 'C'])), ['C', 'D', 'C'])
  assert.deepEqual(keysOf(chartOf('B', [null, 'D'])), ['B', 'D'])
})

test('how far it is from one key to another is by the nearer way, and there and back is nowhere', async () => {
  assert.equal(stepBetween('B', 'D'), 3)
  assert.equal(stepBetween('D', 'B'), -3)
  assert.equal(stepBetween('F#', 'Gb'), 0)
  await fc.assert(
    fc.property(anyKey, anyKey, (from, to) => {
      const step = stepBetween(from, to)
      assert.ok(step >= -6 && step <= 5)
      assert.equal((step + stepBetween(to, from) + 12) % 12, 0)
    })
  )
})

test('moving a song to another key moves every key it goes through as far', async () => {
  await fc.assert(
    fc.property(
      anyKey,
      anyKey,
      fc.array(fc.option(anyKey), { minLength: 1, maxLength: 6 }),
      (from, to, changes) => {
        const chart = chartOf(from, changes)
        const steps = (keys: string[]) => keys.slice(1).map((key, i) => stepBetween(keys[i], key))
        const before = keysOf(chart)
        transposeSong(chart, from, to)
        chart.metadata.key = to
        const after = keysOf(chart)
        assert.equal(after[0], to)
        assert.deepEqual(steps(after), steps(before))
      }
    )
  )
})
