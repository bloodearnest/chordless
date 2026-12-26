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
  assert.deepEqual(everythingStates('both', [false, false]), [
    { hideMode: 'none', isCollapsed: false, isHidden: false },
    { hideMode: 'none', isCollapsed: false, isHidden: false },
  ])
  // ('lyrics' hides the chords, and 'chords' hides the lyrics)
  assert.equal(everythingStates('lyrics', [false])[0].hideMode, 'chords')
  assert.equal(everythingStates('chords', [false])[0].hideMode, 'lyrics')
  // (a part whose words are not the song's prints its chords, or where chords are not printed its name)
  assert.equal(everythingStates('both', [true])[0].hideMode, 'lyrics')
  assert.equal(everythingStates('lyrics', [true])[0].hideMode, 'collapse')
  assert.deepEqual(everythingStates('both', []), [])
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
  // (and who arranged it after them, from the chart or a record that has it as the writer)
  assert.equal(printAuthor({ artist: 'A', arranger: 'B' }, 'Library'), 'A, Arranged by B')
  assert.equal(printAuthor({}, 'Arranged by B'), 'Arranged by B')
})

test('a notice from SongSelect is kept as it is, with the licence on the song’s line (added if the trailer has none)', () => {
  const trailer =
    'CCLI Song # 123\nA. Writer\n© 2020 Some Music\nFor use solely with the SongSelect Terms of Use'
  const song = { metadata: { ccliTrailer: trailer } }
  // (no licence known, none in it: as it is)
  assert.deepEqual(printNotice(song, ''), trailer.split('\n'))
  assert.deepEqual(printNotice(song, '987'), [
    'CCLI Song # 123 | CCLI License # 987',
    'A. Writer',
    '© 2020 Some Music',
    'For use solely with the SongSelect Terms of Use',
  ])
  // (its own licence line is joined to the song's, once)
  const licensed = { metadata: { ccliTrailer: `${trailer}\nCCLI License # 555` } }
  assert.deepEqual(printNotice(licensed, '987'), [
    'CCLI Song # 123 | CCLI License # 555',
    'A. Writer',
    '© 2020 Some Music',
    'For use solely with the SongSelect Terms of Use',
  ])
})

test('the writers’ line is left out when it is the writers already printed under the title, and only then', () => {
  const trailer =
    'CCLI Song # 1\nIsaac Watts, Chris Tomlin & Ed Cash\n© 2020 Some Music\nCCLI License # 5'
  const song = { metadata: { ccliTrailer: trailer } }
  const without = ['CCLI Song # 1 | CCLI License # 5', '© 2020 Some Music']
  // (as the title's line says them, with "and" or "&", commas and capitals not telling them apart)
  assert.deepEqual(printNotice(song, '', 'Isaac Watts, Chris Tomlin and Ed Cash'), without)
  assert.deepEqual(printNotice(song, '', 'isaac watts chris tomlin & ed cash'), without)
  // (other writers, or none printed there: it stays, as the chart's notice)
  assert.equal(
    printNotice(song, '', 'Someone Else').includes('Isaac Watts, Chris Tomlin & Ed Cash'),
    true
  )
  assert.equal(printNotice(song, '').includes('Isaac Watts, Chris Tomlin & Ed Cash'), true)
})

test('a chart with no notice gets the copyright, and the song number with the licence, it has, and no more', () => {
  assert.deepEqual(
    printNotice({ metadata: { copyright: '© 1999 Hymns' }, ccliNumber: '42' }, '777'),
    ['© 1999 Hymns', 'CCLI Song # 42 | CCLI License # 777']
  )
  // (no song number: no licence line either, as the chart does not say it is a licensed song)
  assert.deepEqual(printNotice({ metadata: {} }, '777'), [])
  assert.deepEqual(printNotice({ metadata: { ccli: '9' } }, ''), ['CCLI Song # 9'])
})

test('a song with no key, tempo or time has no line under its title', () => {
  assert.equal(printMeta({}), '')
})
