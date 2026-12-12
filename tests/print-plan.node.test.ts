import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  everythingStates,
  printAuthor,
  printMeta,
  printNotice,
  printsSheet,
} from '../src/js/setlist/print-plan.ts'

test('everything: every part is shown and open, in the one hide mode the song prints as', () => {
  assert.deepEqual(everythingStates('both', 2), [
    { hideMode: 'none', isCollapsed: false, isHidden: false },
    { hideMode: 'none', isCollapsed: false, isHidden: false },
  ])
  // ('lyrics' hides the chords, and 'chords' hides the lyrics)
  assert.equal(everythingStates('lyrics', 1)[0].hideMode, 'chords')
  assert.equal(everythingStates('chords', 1)[0].hideMode, 'lyrics')
  assert.deepEqual(everythingStates('both', 0), [])
})

test('a song prints as its lead sheet when it is chosen (everything) or shown as one (as set), and has one', () => {
  const has = { hasSheet: true, shownAsSheet: false }
  assert.equal(printsSheet('everything', 'sheet', has), true)
  assert.equal(printsSheet('everything', 'both', { ...has, shownAsSheet: true }), false)
  assert.equal(printsSheet('as-set', 'both', { ...has, shownAsSheet: true }), true)
  assert.equal(printsSheet('as-set', 'sheet', has), false)
  // (a song with no lead sheet cannot, whatever was asked)
  assert.equal(printsSheet('everything', 'sheet', { hasSheet: false, shownAsSheet: true }), false)
  assert.equal(printsSheet('as-set', 'both', { hasSheet: false, shownAsSheet: true }), false)
})

test('the line under the title is as SongSelect has it, and leaves out what is not known', () => {
  assert.equal(printMeta({ key: 'G', tempo: 72, time: '4/4' }), 'Key - G | Tempo - 72 | Time - 4/4')
  assert.equal(printMeta({ key: 'Bb', capo: 3 }), 'Key - Bb | Capo - 3')
  assert.equal(printMeta({ key: ' ', tempo: null, time: undefined, capo: 0 }), '')
})

test('the writers are the chart’s, else the library’s, else the artist', () => {
  assert.equal(printAuthor({ author: 'A. Writer' }, 'Library'), 'A. Writer')
  assert.equal(printAuthor({}, 'Library'), 'Library')
  assert.equal(printAuthor({ artist: 'The Band' }, null), 'The Band')
  assert.equal(printAuthor({}, undefined), '')
})

test('a notice from SongSelect is kept as it is, with the licence added when it has none', () => {
  const trailer =
    'CCLI Song # 123\nA. Writer\n© 2020 Some Music\nFor use solely with the SongSelect Terms of Use'
  const song = { metadata: { ccliTrailer: trailer } }
  assert.deepEqual(printNotice(song, ''), trailer.split('\n'))
  assert.deepEqual(printNotice(song, '987').at(-1), 'CCLI License # 987')
  const licensed = { metadata: { ccliTrailer: `${trailer}\nCCLI License # 555` } }
  assert.equal(printNotice(licensed, '987').filter(line => /License/.test(line)).length, 1)
})

test('a chart with no notice gets the copyright, song number and licence it has, and no more', () => {
  assert.deepEqual(
    printNotice({ metadata: { copyright: '© 1999 Hymns' }, ccliNumber: '42' }, '777'),
    ['© 1999 Hymns', 'CCLI Song # 42', 'CCLI License # 777']
  )
  // (no song number: no licence line either, as the chart does not say it is a licensed song)
  assert.deepEqual(printNotice({ metadata: {} }, '777'), [])
  assert.deepEqual(printNotice({ metadata: { ccli: '9' } }, ''), ['CCLI Song # 9'])
})

test('a song with no key, tempo or time has no line under its title', () => {
  assert.equal(printMeta({}), '')
})
