/**
 * Where a song's cues are kept and who may share one (src/js/cues/store.ts): two places,
 * a cue moves between them keeping its id, and what cannot be shared is refused.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  allCues,
  canShareCues,
  changedSources,
  DEFAULT_CUE_KIND,
  kindAllowed,
  noSources,
  putCue,
  removeCue,
  sharedCues,
  songNote,
  withCues,
} from '../src/js/cues/store.ts'
import type { ChartCue, Setlist, SetlistEntry } from '../src/js/data-types.ts'
import { setlistContentHash } from '../src/js/sync/setlist-hash.ts'
import { makeCue } from './builders.ts'

const ink: ChartCue = {
  ...makeCue('ink'),
  body: { kind: 'ink', strokes: [[0, 0, 1, 1]], w: 10, h: 10 },
}

test('a cue goes where its kind says, and moves between kinds keeping its id', () => {
  let s = putCue(noSources(), makeCue('a'), 'private')
  assert.deepEqual(
    s.private.map(each => each.id),
    ['a']
  )
  s = putCue(s, makeCue('a', { kind: 'song' }, 'edited'), 'shared')
  assert.deepEqual(s.private, [])
  assert.deepEqual(
    s.shared.map(each => each.body),
    [{ kind: 'text', text: 'edited' }]
  )
  s = putCue(s, makeCue('a'), 'private')
  assert.deepEqual(s.shared, [])
  assert.deepEqual(
    s.private.map(each => each.id),
    ['a']
  )
})

test('a song has its cue when there is one on the whole of it for everyone', () => {
  const onSong = makeCue('a', { kind: 'song' })
  const mine = putCue(noSources(), onSong, 'private')
  const everyones = putCue(noSources(), onSong, 'shared')
  assert.equal(Boolean(songNote(noSources())), false)
  assert.equal(Boolean(songNote(everyones)), true)
  // (one of their own, from when there could be one, leaves everyone's to be written)
  assert.equal(Boolean(songNote(mine)), false)
  // (one on a section is not on the song, and a drawing is not edited as text)
  const drawn: ChartCue = { ...ink, anchor: { kind: 'song' } }
  const onTitle = makeCue('b', { kind: 'section', label: 'Chorus', nth: 0 })
  assert.equal(Boolean(songNote({ shared: [onTitle], private: [drawn] })), false)
})

test('the place a cue is not moved from is left as it was (same array), so only changes are written', () => {
  const before = putCue(noSources(), makeCue('a'), 'private')
  const after = putCue(before, makeCue('b'), 'shared')
  assert.deepEqual(changedSources(before, after), ['shared'])
  assert.deepEqual(changedSources(before, before), [])
  assert.deepEqual(changedSources(after, removeCue(after, 'a')), ['private'])
})

test('shared cues are text only: a drawing is refused, and stays private', () => {
  assert.throws(() => putCue(noSources(), ink, 'shared'))
  assert.doesNotThrow(() => putCue(noSources(), ink, 'private'))
  assert.equal(kindAllowed('shared', ink, true), false)
  assert.equal(kindAllowed('shared', makeCue('a'), false), false)
  assert.equal(kindAllowed('shared', makeCue('a'), true), true)
  assert.equal(kindAllowed('private', ink, false), true)
})

test('every cue shows once, with the kind it is kept as', () => {
  const s = {
    shared: [makeCue('a') as never],
    private: [makeCue('a'), makeCue('b')],
  }
  assert.deepEqual(
    allCues(s).map(({ cue: each, kind }) => [each.id, kind]),
    [
      ['a', 'shared'],
      ['b', 'private'],
    ]
  )
})

test('who may share: those who can write the setlist, and not on a received one', () => {
  assert.equal(canShareCues(undefined, {}), true)
  assert.equal(canShareCues({}, {}), true)
  assert.equal(canShareCues({ team: { role: 'owner' } }, {}), true)
  assert.equal(canShareCues({ team: { role: 'admin' } }, {}), true)
  assert.equal(canShareCues({ team: { role: 'writer' } }, {}), true)
  assert.equal(canShareCues({ team: { role: 'reader' } }, {}), false)
  assert.equal(canShareCues({ readOnly: true }, {}), false)
  assert.equal(canShareCues({ team: { role: 'writer' }, readOnly: true }, {}), false)
  assert.equal(canShareCues({}, { received: { fileId: 'x' } }), false)
})

test('an entry with no shared cues is left as it was, so its hash does not change', () => {
  const entry = {
    songId: 's',
    songUuid: 'u',
    order: 0,
    key: null,
    tempo: null,
    notes: '',
  } as SetlistEntry
  const before = JSON.stringify(entry)
  withCues(entry, [])
  assert.equal(JSON.stringify(entry), before)
  withCues(entry, [makeCue('a') as never])
  assert.equal(entry.annotations?.length, 1)
  withCues(entry, [])
  assert.equal(JSON.stringify(entry), before)
})

test('a shared cue changes the setlist’s content hash, so it syncs', () => {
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
  withCues(entry, [makeCue('a') as never])
  assert.notEqual(setlistContentHash(setlist), before)
})

test('a new cue is just the user’s: nothing is shared by surprise', () => {
  assert.equal(DEFAULT_CUE_KIND, 'private')
})

test('a song’s note is shown as a cue on the whole of it, until the shared ones are written', () => {
  const entry = {
    songId: 's',
    order: 0,
    key: null,
    tempo: null,
    notes: ' V1 - C\nPiano ',
  } as SetlistEntry
  const [note, ...rest] = sharedCues(entry, '2026-12-27')
  assert.deepEqual(
    [note.anchor, note.body.text, rest.length],
    [{ kind: 'song' }, 'V1 - C\nPiano', 0]
  )

  // Another is added: the note is one of them from now on, with an id of its own, and is not there twice
  withCues(entry, [note, makeCue('a') as never])
  assert.equal(entry.notes, '')
  assert.equal(entry.annotations?.length, 2)
  assert.notEqual(entry.annotations?.[0].id, note.id)
  assert.deepEqual(sharedCues(entry), entry.annotations)

  // The same email again says nothing new; another note is shown beside it
  entry.notes = 'V1 - C\nPiano'
  assert.equal(sharedCues(entry).length, 2)
  entry.notes = 'No piano'
  assert.equal(sharedCues(entry).length, 3)

  // Deleted, it is gone
  withCues(entry, [])
  assert.deepEqual(sharedCues(entry), [])
  assert.deepEqual(sharedCues(undefined), [])
})
