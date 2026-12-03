import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nameList } from '../src/js/utils/name-list.ts'

test('names are said as a list in a sentence', () => {
  assert.equal(nameList([]), '')
  assert.equal(nameList(['Youth']), 'Youth')
  assert.equal(nameList(['Sunday Worship', 'Youth']), 'Sunday Worship and Youth')
  assert.equal(nameList(['Sunday Worship', 'Youth', 'Kids']), 'Sunday Worship, Youth and Kids')
})
