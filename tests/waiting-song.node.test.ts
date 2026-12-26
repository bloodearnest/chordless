/** What a song waiting to be imported still needs (src/js/waiting-song.ts, docs/IMPORT_WIZARD.md, "What was decided") */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { needOf, type WaitingSong } from '../src/js/waiting-song.ts'

const file = (key: string | null = 'G') => ({ key, name: null })
const song = (over: Partial<WaitingSong>): WaitingSong => ({
  id: 'one',
  version: 1,
  createdAt: '',
  expiresAt: '',
  title: 'Holy',
  ccli: null,
  songSelect: true,
  pickedKey: null,
  lacks: [],
  chart: null,
  sheet: null,
  ...over,
})

test('a SongSelect song needs both files, unless SongSelect has not got the other', () => {
  assert.equal(needOf(song({ chart: file() })), 'sheet')
  assert.equal(needOf(song({ sheet: file() })), 'chart')
  assert.equal(needOf(song({ chart: file(), sheet: file() })), null)
  assert.equal(needOf(song({ chart: file(), lacks: ['sheet'] })), null)
  assert.equal(needOf(song({ sheet: file(), lacks: ['chart'] })), null)
  assert.equal(
    needOf(song({ lacks: ['chart', 'sheet'] })),
    'chart',
    'with neither there is no song'
  )
})

test('any other song needs only its ChordPro', () => {
  assert.equal(needOf(song({ songSelect: false, chart: file() })), null)
  assert.equal(needOf(song({ songSelect: false, sheet: file(), lacks: ['chart'] })), 'chart')
})

test('two files are in one key: the same, its relative minor, or the same by another name', () => {
  const keys = (chart: string | null, sheet: string | null) =>
    needOf(song({ chart: file(chart), sheet: file(sheet) }))
  assert.equal(keys('G', 'A'), 'one-key')
  assert.equal(keys('Em', 'G'), null)
  assert.equal(keys('Em', 'E'), 'one-key')
  assert.equal(keys('C#', 'Db'), null)
  assert.equal(keys(null, 'G'), null, 'a chart that names no key is not told it is in another')
  assert.equal(keys('G', null), null)
  assert.equal(keys('G', 'not a key'), null)
})
