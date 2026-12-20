import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lighthouseBudget } from '../scripts/lighthouse-budget.ts'

test('one slow sample does not spoil a passing median, including equality', () => {
  assert.equal(lighthouseBudget([6000, 2400, 2500], 'max', 2500).missed, false)
  assert.equal(lighthouseBudget([80, 100, 65], 'min', 80).missed, false)
})

test('a missed budget still returns every sample and its median for Honeycomb', () => {
  assert.deepEqual(lighthouseBudget([4200, 3600, 4300], 'max', 2500), {
    values: [4200, 3600, 4300],
    median: 4200,
    missed: true,
  })
  assert.equal(lighthouseBudget([78, 79, 80], 'min', 80).missed, true)
})

test('incomplete Lighthouse results cannot pass', () => {
  assert.throws(() => lighthouseBudget([100, 100], 'min', 80))
  assert.throws(() => lighthouseBudget([100, undefined, 90], 'min', 80))
  assert.throws(() => lighthouseBudget([100, NaN, 90], 'min', 80))
})
