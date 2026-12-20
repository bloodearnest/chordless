import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lighthouseBudget } from '../scripts/lighthouse-budget.ts'

test('one slow sample does not spoil a passing median, including equality', () => {
  assert.equal(lighthouseBudget([6000, 2400, 2500], 4200, 'max', 2500, 4000).result, 'pass')
  assert.equal(lighthouseBudget([80, 100, 65], 70, 'min', 80).result, 'pass')
})

test('a first miss only warns, and an alert needs consecutive misses of the same limit', () => {
  const lcp = [4200, 3600, 4300]
  assert.equal(lighthouseBudget(lcp, undefined, 'max', 2500, 4000).result, 'warn')
  assert.equal(lighthouseBudget(lcp, 4000, 'max', 2500, 4000).result, 'warn')
  assert.equal(lighthouseBudget(lcp, 4100, 'max', 2500, 4000).result, 'fail')
  assert.equal(lighthouseBudget([78, 79, 80], 75, 'min', 80).result, 'fail')
})

test('incomplete Lighthouse results cannot pass', () => {
  assert.throws(() => lighthouseBudget([100, 100], undefined, 'min', 80))
  assert.throws(() => lighthouseBudget([100, undefined, 90], undefined, 'min', 80))
  assert.throws(() => lighthouseBudget([100, NaN, 90], undefined, 'min', 80))
})
