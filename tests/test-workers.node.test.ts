// How many tests run at once on a machine (scripts/test-workers.ts)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { testWorkers } from '../scripts/test-workers.ts'

const on = (processors: number, asked?: string, atLeast?: number) =>
  // (none asked for is '', as undefined is what this run itself was given)
  testWorkers({ processors, asked: asked ?? '', ...(atLeast ? { atLeast } : {}) })

test('is one for every two processors, and four at most', () => {
  assert.deepEqual(
    [1, 2, 4, 6, 8, 24].map(processors => on(processors)),
    [1, 1, 2, 3, 4, 4]
  )
})

test('is as many as it has to be, on a machine with few', () => {
  assert.equal(on(3, undefined, 2), 2)
  assert.equal(on(24, undefined, 2), 4)
})

test('is the number asked for, more than four too, and not one that makes no sense', () => {
  assert.equal(on(24, '9'), 9)
  assert.equal(on(3, '1', 2), 1)
  for (const asked of ['', '0', '-2', 'lots', '2.5']) assert.equal(on(24, asked), 4, asked)
})
