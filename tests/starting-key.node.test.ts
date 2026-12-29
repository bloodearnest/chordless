/** The key a song goes into a setlist in until somebody says (src/js/import/starting-key.ts) */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startingKey } from '../src/js/import/starting-key.ts'

test('a song starts in the key it came with, where the song can be moved to it, and else in its own', () => {
  assert.equal(startingKey('C', 'D'), 'D')
  assert.equal(startingKey('Am', 'Bm'), 'Bm')
  assert.equal(startingKey('C', null), 'C')
  assert.equal(startingKey(null, 'D'), 'D')
  assert.equal(startingKey(undefined, undefined), null)
  assert.equal(startingKey('C', 'Dm'), 'C', 'a major song is not moved to a minor key')
  assert.equal(startingKey('C', 'no key'), 'C')
})
