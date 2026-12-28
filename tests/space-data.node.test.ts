/** The checks a setlist record passes before it is written (worker/src/space-data.ts): what is refused, and with what words */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Invalid, parseSetlist } from '../worker/src/space-data.ts'
import { fillJson } from './json-size.ts'

const song = (over: Record<string, unknown> = {}) => ({
  songUuid: 'song-1',
  songId: 'title-a',
  title: 'A',
  ccli: null,
  key: null,
  ...over,
})
const setlist = (over: Record<string, unknown> = {}) => ({
  setlistId: 'sl-1',
  date: '2026-12-06',
  time: '',
  type: '',
  name: '',
  createdAt: '2026-12-01T00:00:00Z',
  songs: [song()],
  ...over,
})
const refused = (record: unknown, pattern: RegExp) =>
  assert.throws(
    () => parseSetlist(record, 'sl-1'),
    error => error instanceof Invalid && pattern.test(error.message)
  )

test('takes a setlist with its songs, and fills in what it leaves out', () => {
  const parsed = parseSetlist(setlist({ time: '10:30', leaderName: ' Ann ' }), 'sl-1')
  assert.equal(parsed.setlistId, 'sl-1')
  assert.equal(parsed.time, '10:30')
  assert.equal(parsed.songs[0].tempo, null)
  assert.deepEqual(parsed.songs[0].annotations, [])
  assert.deepEqual(parsed.body, {})
})

test('refuses what is not this setlist, has no date, or has songs that are not songs', () => {
  refused('nope', /not this setlist/)
  refused(setlist({ setlistId: 'other' }), /not this setlist/)
  refused(setlist({ date: 'tomorrow' }), /YYYY-MM-DD/)
  refused(setlist({ songs: 'x' }), /list/)
  refused(setlist({ songs: Array.from({ length: 301 }, () => song()) }), /at most 300/)
  refused(setlist({ songs: ['x'] }), /must be an object/)
  refused(setlist({ songs: [song({ tempo: 1.5 })] }), /tempo/)
  refused(setlist({ songs: [song({ tempo: 2000 })] }), /tempo/)
  refused(setlist({ songs: [song({ songUuid: '' })] }), /songUuid/)
  refused(setlist({ body: [] }), /body/)
  refused(
    setlist({ songs: [song({ annotations: Array.from({ length: 101 }, () => 1) })] }),
    /annotations/
  )
  refused(setlist({ songs: [song({ extra: 'x' })] }), /extra/)
  refused(setlist({ songs: [song({ notes: 5 })] }), /notes/)
  refused(setlist({ songs: [song({ title: '   ' })] }), /cannot be empty/)
})

const SLOWLY = {
  id: 'a',
  anchor: { kind: 'song' },
  body: { kind: 'text', text: 'Slowly' },
  modified: '2026-12-01T00:00:00Z',
}

test('keeps an annotation as it is, and one of a kind it does not know, for the newer version that made it', () => {
  const annotations = [
    SLOWLY,
    { ...SLOWLY, id: 'b', anchor: { kind: 'phrase', phrase: 4 }, colour: 'red' },
    { ...SLOWLY, id: 'c', body: { kind: 'picture', of: 'a hand' } },
    { ...SLOWLY, id: 'd', anchor: { kind: 'bar', label: 'Intro', nth: 0, bar: -1 } },
  ]
  const parsed = parseSetlist(setlist({ songs: [song({ annotations })] }), 'sl-1')
  assert.deepEqual(parsed.songs[0].annotations, annotations)
})

test('refuses a broken annotation, saying which song it is on and the way out, and a drawing', () => {
  for (const broken of [
    null,
    { a: 1 },
    { ...SLOWLY, id: '' },
    { ...SLOWLY, anchor: undefined },
    { ...SLOWLY, anchor: { kind: 'section', label: 'Verse' } },
    { ...SLOWLY, anchor: { kind: 'bar', label: 'Intro', nth: 0 } },
    { ...SLOWLY, body: { kind: 'text' } },
  ])
    refused(
      setlist({ songs: [song({ annotations: [SLOWLY, broken] })] }),
      /An annotation on “A” is broken: take the song out/
    )
  const ink = { ...SLOWLY, body: { kind: 'ink', strokes: [], w: 1, h: 1 } }
  refused(setlist({ songs: [song({ annotations: [ink] })] }), /drawing on “A” cannot be shared/)
})

test('takes tempo, notes, annotations and extra when they are right', () => {
  const parsed = parseSetlist(
    setlist({
      songs: [song({ tempo: 72, notes: 'slow\nbuild', annotations: [SLOWLY], extra: { x: 1 } })],
    }),
    'sl-1'
  )
  assert.equal(parsed.songs[0].tempo, 72)
  assert.equal(parsed.songs[0].notes, 'slow\nbuild')
})

test('body and the whole songs list each fit 64 KiB of UTF-8 JSON', () => {
  const body = (text: string) => ({ text })
  const songs = (text: string) => [song({ extra: { text } })]
  const bodyText = fillJson(64 * 1024, body)
  const songText = fillJson(64 * 1024, songs)
  parseSetlist(setlist({ body: body(bodyText), songs: songs(songText) }), 'sl-1')
  refused(setlist({ body: body(`${bodyText}x`) }), /body.*bytes/)
  refused(setlist({ songs: songs(`${songText}x`) }), /songs.*bytes/)
})
