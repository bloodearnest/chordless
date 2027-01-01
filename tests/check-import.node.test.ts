/**
 * What the page trusts of a setlist read from an email (src/js/import/check-import.ts). Anyone can write an email, so the
 * property gives it whatever an answer could hold: what is read is either refused or within the limits, and reads the
 * same if it is checked again. Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/check-import.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { checkCharts, checkImport } from '../src/js/import/check-import.ts'
import type { ImportedSetlist, ImportedSong } from '../src/js/import/email-setlist.ts'
import { markedFromPdf } from '../src/js/import/pdf-chart.ts'
import { makeImportedSong } from './builders.ts'

const song = (title: string, over: Partial<ImportedSong> = {}) =>
  makeImportedSong(title, {
    key: 'G',
    tempo: 72,
    time: '4/4',
    ccli: '1234567',
    chartFilename: `${title}.pdf`,
    listed: title,
    notes: 'drop out at the bridge',
    ...over,
  })

const setlist: ImportedSetlist = {
  name: 'Sunday 25th October',
  date: '2026-10-25',
  dateWarning: null,
  sentDate: '2026-10-11',
  orderFromList: true,
  leader: { name: 'Leader One', email: 'one@example.com' },
  songs: [song('Alpha Song'), song('Bravo Song', { pairedBy: 'elimination', ccli: null })],
  unlisted: [song('Extra Song')],
}

test('a setlist read from an email is read as it is', () => {
  assert.deepEqual(checkImport(JSON.parse(JSON.stringify(setlist))), setlist)
})

test('its note keeps its lines, is cut down, and is left out when there is none', () => {
  const noted = (note: unknown) => checkImport({ ...setlist, note })
  assert.equal(noted('Practice at 9\nBring\ta\u0007 coat ').note, 'Practice at 9\nBring a  coat')
  assert.equal(noted('x'.repeat(5000)).note?.length, 2000)
  // (and a song's)
  const [first] = checkImport({ ...setlist, songs: [song('A', { notes: 'V1 - C\nPiano' })] }).songs
  assert.equal(first.notes, 'V1 - C\nPiano')
  for (const none of ['', '  ', 4, { a: 1 }, null]) assert.equal('note' in noted(none), false)
})

test('what is not a setlist is refused', () => {
  for (const value of [null, 'a setlist', {}, { songs: 'no' }])
    assert.throws(() => checkImport(value), /That email does not hold a setlist/)
  assert.throws(() => checkImport({ songs: [] }), /That email holds no songs/)
})

test('nothing where a person or a song should be is read as having none', () => {
  const read = checkImport({ leader: null, songs: [null, 5, { title: 'Alpha Song' }] })
  assert.deepEqual(read.leader, { name: '', email: '' })
  assert.deepEqual(
    read.songs.map(each => each.title),
    ['Alpha Song']
  )
})

test('a made-up setlist is cut down to what the page can trust', () => {
  const wild = checkImport({
    name: 'x'.repeat(5000),
    date: '25/10/2026',
    leader: { name: 'A\nB', email: 'ONE@Example.com', extra: 'ignored' },
    songs: [
      { title: '<img src=x onerror=alert(1)>', tempo: 'fast', ccli: 'abc', key: 'D' },
      { title: '' },
      ...Array.from({ length: 500 }, (_, i) => ({ title: `S${i}` })),
    ],
  })
  assert.equal(wild.name.length, 500)
  assert.equal(wild.date, '')
  assert.deepEqual(wild.leader, { name: 'A B', email: 'one@example.com' })
  // (a letter longer in lower case does not take an email past the limit: found by a property below)
  const long = checkImport({ leader: { email: 'İ'.repeat(500) }, songs: [{ title: 'S' }] })
  assert.equal(long.leader.email.length, 500)
  assert.ok(wild.songs.length <= 100 && wild.songs.length >= 99)
  assert.equal(wild.songs[0].tempo, null)
  assert.equal(wild.songs[0].ccli, null)
  assert.equal(wild.songs[0].key, 'D')
  assert.ok(wild.songs.every(each => each.title && each.titles.length))
})

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 300),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261211),
}

/** Text of any kind: control characters, letters that change length in another case, and text past the limit */
const anyText = fc.oneof(
  fc.string({ unit: 'grapheme', maxLength: 30 }),
  fc.string({
    unit: fc.constantFrom('a', 'İ', 'ẞ', '\n', '\u0000', '\u202e', '😀', ' '),
    maxLength: 30,
  }),
  fc.string({ unit: fc.constantFrom('x', 'İ'), minLength: 495, maxLength: 520 })
)
/** A note: the same, and longer than the longest */
const anyNote = fc.oneof(
  anyText,
  fc.string({ unit: fc.constantFrom('x', '\n', '\t'), minLength: 990, maxLength: 2010 })
)
/** A field as an answer could hold it: the right kind of value, or anything else */
const wild = <T>(arb: fc.Arbitrary<T>) =>
  fc.oneof({ weight: 4, arbitrary: arb }, { weight: 1, arbitrary: fc.jsonValue({ maxDepth: 1 }) })
const date = fc.oneof(
  fc.date({ noInvalidDate: true }).map(day => day.toISOString().slice(0, 10)),
  anyText
)
const wildSong = wild(
  fc.record(
    {
      title: wild(anyText),
      titles: wild(fc.array(wild(anyText), { maxLength: 12 })),
      author: wild(anyText),
      key: wild(fc.constantFrom('G', 'Bb', 'F#m')),
      tempo: wild(fc.oneof(fc.integer({ min: -5, max: 500 }), fc.double())),
      time: wild(fc.constantFrom('4/4', '6/8')),
      ccli: wild(
        fc.oneof(fc.integer({ min: 0, max: 9_999_999_999 }), fc.stringMatching(/^\d{1,10}$/))
      ),
      chartFilename: wild(anyText),
      listed: wild(anyText),
      notes: wild(anyNote),
      pairedBy: wild(fc.constant('elimination')),
    },
    { requiredKeys: [] }
  )
)
const wildSetlist = fc.record(
  {
    name: wild(anyText),
    date: wild(date),
    dateWarning: wild(anyText),
    sentDate: wild(date),
    orderFromList: wild(fc.boolean()),
    note: wild(anyNote),
    leader: wild(fc.record({ name: wild(anyText), email: wild(anyText) }, { requiredKeys: [] })),
    songs: wild(
      fc.oneof(
        { weight: 15, arbitrary: fc.array(wildSong, { maxLength: 5 }) },
        // (around the limit of 100 songs, now and then: they are slow to make. A song with no title is dropped, so these
        // have one)
        {
          weight: 1,
          arbitrary: fc.array(
            fc.stringMatching(/^\w+$/).map(title => ({ title })),
            { minLength: 98, maxLength: 110 }
          ),
        }
      )
    ),
    unlisted: wild(fc.array(wildSong, { maxLength: 3 })),
  },
  { requiredKeys: [] }
)

const REFUSALS = /That email does not hold a setlist|That email holds no songs/

/** A note keeps its lines, and no other control character */
function assertNote(note: string, longest: number) {
  assert.ok(note.length <= longest, `a note of ${note.length} characters`)
  assert.doesNotMatch(note, /(?!\n)\p{Cc}/u)
}

/** What a checked setlist must be, whatever it came from */
function assertSafe(setlist: ImportedSetlist) {
  if (setlist.note !== undefined) assertNote(setlist.note, 2000)
  const texts = [setlist.name, setlist.dateWarning, setlist.leader.name, setlist.leader.email]
  for (const each of [...setlist.songs, ...setlist.unlisted]) {
    texts.push(each.title, ...each.titles, each.author, each.key, each.time, each.chartFilename)
    texts.push(each.listed)
    assertNote(each.notes, 1000)
    assert.ok(each.title, 'a song has a title')
    assert.ok(each.titles.length > 0 && each.titles.length <= 10)
    assert.ok(
      each.tempo === null || (Number.isInteger(each.tempo) && each.tempo > 0 && each.tempo < 400)
    )
    assert.ok(each.ccli === null || /^\d{4,9}$/.test(each.ccli), String(each.ccli))
  }
  for (const each of texts) {
    if (each === null) continue
    assert.ok(each.length <= 500, `${each.length} characters`)
    assert.doesNotMatch(each, /\p{Cc}/u)
  }
  assert.ok(setlist.songs.length <= 100 && setlist.unlisted.length <= 100)
  assert.ok(setlist.songs.length + setlist.unlisted.length > 0)
  for (const day of [setlist.date, setlist.sentDate]) assert.match(day, /^(\d{4}-\d{2}-\d{2})?$/)
}

test('whatever an email held is refused, or read within the limits and the same if it is read again', async () => {
  await fc.assert(
    fc.property(fc.oneof({ weight: 5, arbitrary: wildSetlist }, fc.jsonValue()), value => {
      let setlist: ImportedSetlist
      try {
        setlist = checkImport(value)
      } catch (error) {
        assert.match(String(error), REFUSALS)
        return
      }
      assertSafe(setlist)
      assert.deepEqual(checkImport(JSON.parse(JSON.stringify(setlist))), setlist)
    }),
    params
  )
})

test('of the charts that came with an email, only what was read from a PDF is taken, up to a size', () => {
  const chart = markedFromPdf('[G]one', [])
  assert.deepEqual(
    [
      ...checkCharts([
        { filename: 'a.pdf', chordpro: chart },
        { filename: 'typed.pdf', chordpro: '[G]one' },
        { filename: 'long.pdf', chordpro: `${chart}${'x'.repeat(64 * 1024)}` },
        { filename: '', chordpro: chart },
        { filename: 'none.pdf' },
        null,
        7,
      ]),
    ],
    [['a.pdf', chart]]
  )
  for (const wild of [undefined, null, {}, 'a']) assert.equal(checkCharts(wild).size, 0)
  const many = Array.from({ length: 101 }, (_, i) => ({ filename: `${i}.pdf`, chordpro: chart }))
  assert.equal(checkCharts(many).size, 100)
})
