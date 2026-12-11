/**
 * The link the email Worker replies with (src/js/email-link.ts). Anyone can write a link, so the properties give it
 * whatever a link could hold: what is read is either refused or within the limits, reads the same if it is checked
 * again, and comes through a link as it went in. Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/email-link.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { checkImport, decodeImport, encodeImport } from '../src/js/email-link.ts'
import type { ImportedSetlist, ImportedSong } from '../src/js/email-setlist.ts'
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

const hostile = async (value: unknown) => {
  const { Buffer } = await import('node:buffer')
  const { deflateRawSync } = await import('node:zlib')
  const bytes = deflateRawSync(Buffer.from(JSON.stringify(value)))
  return bytes.toString('base64url')
}

test('a setlist survives the trip through a link', async () => {
  const fragment = await encodeImport(setlist)
  assert.match(fragment, /^[\w-]+$/, 'safe in a URL')
  assert.deepEqual(await decodeImport(fragment), setlist)
  assert.deepEqual(await decodeImport(`#${fragment}`), setlist)
})

test('a link for a setlist of a dozen songs is short enough to send', async () => {
  const many = { ...setlist, songs: Array.from({ length: 12 }, (_, i) => song(`Song number ${i}`)) }
  assert.ok((await encodeImport(many)).length < 1500)
})

test('what is not a setlist is refused', async () => {
  await assert.rejects(decodeImport('not-a-link!'))
  await assert.rejects(decodeImport(await hostile({ songs: 'no' })))
  await assert.rejects(decodeImport(await hostile({ songs: [] })), /That link holds no songs/)
  // Base64 that is not compressed data
  await assert.rejects(decodeImport('AAAAAAAA'), /damaged/)
})

test('a link with nothing where a person or a song should be is read as having none', async () => {
  const link = await decodeImport(
    await hostile({ leader: null, songs: [null, 5, { title: 'Alpha Song' }] })
  )
  assert.deepEqual(link.leader, { name: '', email: '' })
  assert.deepEqual(
    link.songs.map(each => each.title),
    ['Alpha Song']
  )
})

test('a made-up link is cut down to what the page can trust', async () => {
  const wild = await decodeImport(
    await hostile({
      name: 'x'.repeat(5000),
      date: '25/10/2026',
      leader: { name: 'A\nB', email: 'ONE@Example.com', extra: 'ignored' },
      songs: [
        { title: '<img src=x onerror=alert(1)>', tempo: 'fast', ccli: 'abc', key: 'D' },
        { title: '' },
        ...Array.from({ length: 500 }, (_, i) => ({ title: `S${i}` })),
      ],
    })
  )
  assert.equal(wild.name.length, 500)
  assert.equal(wild.date, '')
  assert.deepEqual(wild.leader, { name: 'A B', email: 'one@example.com' })
  // (a letter longer in lower case does not take an email past the limit: found by a property below)
  const long = await decodeImport(
    await hostile({ leader: { email: 'İ'.repeat(500) }, songs: [{ title: 'S' }] })
  )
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
/** A field as a link could hold it: the right kind of value, or anything else */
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
      notes: wild(anyText),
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

const REFUSALS = /That link does not hold a setlist|That link holds no songs/

/** What a checked setlist must be, whatever it came from */
function assertSafe(setlist: ImportedSetlist) {
  const texts = [setlist.name, setlist.dateWarning, setlist.leader.name, setlist.leader.email]
  for (const each of [...setlist.songs, ...setlist.unlisted]) {
    texts.push(each.title, ...each.titles, each.author, each.key, each.time, each.chartFilename)
    texts.push(each.listed, each.notes)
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

test('whatever a link holds is refused, or read within the limits and the same if it is read again', () => {
  fc.assert(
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

test('a setlist that has been read comes through a link as it went in', async () => {
  await fc.assert(
    fc.asyncProperty(wildSetlist, async value => {
      let setlist: ImportedSetlist
      try {
        setlist = checkImport(value)
      } catch {
        return
      }
      const fragment = await encodeImport(setlist)
      assert.match(fragment, /^[\w-]+$/)
      assert.deepEqual(await decodeImport(fragment), setlist)
    }),
    params
  )
})

test('a link that has been typed, cut short or damaged is refused with a reason, never an error of its own', async () => {
  const good = await encodeImport(setlist)
  await fc.assert(
    fc.asyncProperty(
      fc.oneof(
        fc.string(),
        fc.integer({ min: 0, max: good.length - 1 }).map(end => good.slice(0, end)),
        fc
          .tuple(fc.integer({ min: 0, max: good.length - 1 }), fc.constantFrom(...'AZaz09-_'))
          .map(([at, char]) => good.slice(0, at) + char + good.slice(at + 1))
      ),
      async fragment => {
        try {
          assertSafe(await decodeImport(fragment))
        } catch (error) {
          assert.match(
            String(error),
            /That link (is damaged or incomplete|does not hold a setlist|holds no songs)/
          )
        }
      }
    ),
    params
  )
})
