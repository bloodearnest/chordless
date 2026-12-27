/**
 * Where a song's annotations are kept and who may share one (src/js/annotations/store.ts): two places,
 * an annotation moves between them keeping its id, and what cannot be shared is refused.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  allAnnotations,
  canShareAnnotations,
  changedSources,
  DEFAULT_ANNOTATION_KIND,
  hasSongAnnotation,
  kindAllowed,
  noSources,
  putAnnotation,
  removeAnnotation,
  sharedAnnotations,
  withAnnotations,
} from '../src/js/annotations/store.ts'
import type { ChartAnnotation, Setlist, SetlistEntry } from '../src/js/data-types.ts'
import { setlistContentHash } from '../src/js/sync/setlist-hash.ts'
import { makeAnnotation } from './builders.ts'

const ink: ChartAnnotation = {
  ...makeAnnotation('ink'),
  body: { kind: 'ink', strokes: [[0, 0, 1, 1]], w: 10, h: 10 },
}

test('an annotation goes where its kind says, and moves between kinds keeping its id', () => {
  let s = putAnnotation(noSources(), makeAnnotation('a'), 'private')
  assert.deepEqual(
    s.private.map(each => each.id),
    ['a']
  )
  s = putAnnotation(s, makeAnnotation('a', { kind: 'song' }, 'edited'), 'shared')
  assert.deepEqual(s.private, [])
  assert.deepEqual(
    s.shared.map(each => each.body),
    [{ kind: 'text', text: 'edited' }]
  )
  s = putAnnotation(s, makeAnnotation('a'), 'private')
  assert.deepEqual(s.shared, [])
  assert.deepEqual(
    s.private.map(each => each.id),
    ['a']
  )
})

test('a song has its annotation when there is one on the whole of it that the person can change', () => {
  const onSong = makeAnnotation('a', { kind: 'song' })
  const mine = putAnnotation(noSources(), onSong, 'private')
  const everyones = putAnnotation(noSources(), onSong, 'shared')
  for (const mayShare of [true, false]) {
    assert.equal(hasSongAnnotation(noSources(), mayShare), false)
    assert.equal(hasSongAnnotation(mine, mayShare), true)
  }
  assert.equal(hasSongAnnotation(everyones, true), true)
  // (somebody who can only read the leader's may still write their own)
  assert.equal(hasSongAnnotation(everyones, false), false)
  // (one on a section is not on the song, and a drawing is not edited as text)
  const drawn: ChartAnnotation = { ...ink, anchor: { kind: 'song' } }
  const onTitle = makeAnnotation('b', { kind: 'section', label: 'Chorus', nth: 0 })
  assert.equal(hasSongAnnotation({ shared: [], private: [onTitle, drawn] }, true), false)
})

test('the place an annotation is not moved from is left as it was (same array), so only changes are written', () => {
  const before = putAnnotation(noSources(), makeAnnotation('a'), 'private')
  const after = putAnnotation(before, makeAnnotation('b'), 'shared')
  assert.deepEqual(changedSources(before, after), ['shared'])
  assert.deepEqual(changedSources(before, before), [])
  assert.deepEqual(changedSources(after, removeAnnotation(after, 'a')), ['private'])
})

test('shared annotations are text only: a drawing is refused, and stays private', () => {
  assert.throws(() => putAnnotation(noSources(), ink, 'shared'))
  assert.doesNotThrow(() => putAnnotation(noSources(), ink, 'private'))
  assert.equal(kindAllowed('shared', ink, true), false)
  assert.equal(kindAllowed('shared', makeAnnotation('a'), false), false)
  assert.equal(kindAllowed('shared', makeAnnotation('a'), true), true)
  assert.equal(kindAllowed('private', ink, false), true)
})

test('every annotation shows once, with the kind it is kept as', () => {
  const s = {
    shared: [makeAnnotation('a') as never],
    private: [makeAnnotation('a'), makeAnnotation('b')],
  }
  assert.deepEqual(
    allAnnotations(s).map(({ annotation: each, kind }) => [each.id, kind]),
    [
      ['a', 'shared'],
      ['b', 'private'],
    ]
  )
})

test('who may share: those who can write the setlist, and not on a received one', () => {
  assert.equal(canShareAnnotations(undefined, {}), true)
  assert.equal(canShareAnnotations({}, {}), true)
  assert.equal(canShareAnnotations({ team: { role: 'owner' } }, {}), true)
  assert.equal(canShareAnnotations({ team: { role: 'admin' } }, {}), true)
  assert.equal(canShareAnnotations({ team: { role: 'writer' } }, {}), true)
  assert.equal(canShareAnnotations({ team: { role: 'reader' } }, {}), false)
  assert.equal(canShareAnnotations({ readOnly: true }, {}), false)
  assert.equal(canShareAnnotations({ team: { role: 'writer' }, readOnly: true }, {}), false)
  assert.equal(canShareAnnotations({}, { received: { fileId: 'x' } }), false)
})

test('an entry with no shared annotations is left as it was, so its hash does not change', () => {
  const entry = {
    songId: 's',
    songUuid: 'u',
    order: 0,
    key: null,
    tempo: null,
    notes: '',
  } as SetlistEntry
  const before = JSON.stringify(entry)
  withAnnotations(entry, [])
  assert.equal(JSON.stringify(entry), before)
  withAnnotations(entry, [makeAnnotation('a') as never])
  assert.equal(entry.annotations?.length, 1)
  withAnnotations(entry, [])
  assert.equal(JSON.stringify(entry), before)
})

test('a shared annotation changes the setlist’s content hash, so it syncs', () => {
  const entry = {
    songId: 's',
    songUuid: 'u',
    order: 0,
    key: null,
    tempo: null,
    notes: '',
  } as SetlistEntry
  const setlist = { id: 'x', date: '2026-11-01', songs: [entry] } as unknown as Setlist
  const before = setlistContentHash(setlist)
  withAnnotations(entry, [makeAnnotation('a') as never])
  assert.notEqual(setlistContentHash(setlist), before)
})

test('a new annotation is just the user’s: nothing is shared by surprise', () => {
  assert.equal(DEFAULT_ANNOTATION_KIND, 'private')
})

test('a song’s note is shown as an annotation on the whole of it, until the shared ones are written', () => {
  const entry = {
    songId: 's',
    order: 0,
    key: null,
    tempo: null,
    notes: ' V1 - C\nPiano ',
  } as SetlistEntry
  const [note, ...rest] = sharedAnnotations(entry, '2026-12-27')
  assert.deepEqual(
    [note.anchor, note.body.text, rest.length],
    [{ kind: 'song' }, 'V1 - C\nPiano', 0]
  )

  // Another is added: the note is one of them from now on, with an id of its own, and is not there twice
  withAnnotations(entry, [note, makeAnnotation('a') as never])
  assert.equal(entry.notes, '')
  assert.equal(entry.annotations?.length, 2)
  assert.notEqual(entry.annotations?.[0].id, note.id)
  assert.deepEqual(sharedAnnotations(entry), entry.annotations)

  // The same email again says nothing new; another note is shown beside it
  entry.notes = 'V1 - C\nPiano'
  assert.equal(sharedAnnotations(entry).length, 2)
  entry.notes = 'No piano'
  assert.equal(sharedAnnotations(entry).length, 3)

  // Deleted, it is gone
  withAnnotations(entry, [])
  assert.deepEqual(sharedAnnotations(entry), [])
  assert.deepEqual(sharedAnnotations(undefined), [])
})
