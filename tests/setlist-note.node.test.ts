/** The leader's note on a whole setlist (src/js/setlist/setlist-note.ts), and how it goes to the server and comes back */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Setlist } from '../src/js/data-types.ts'
import { setlistNote } from '../src/js/setlist/setlist-note.ts'
import { describeSetlistChange } from '../src/js/sync/setlist-diff.ts'
import { localRecord, sharedRecord } from '../src/js/sync/space-data-records.ts'
import type { SpaceSetlist } from '../src/js/sync/space-data-types.ts'
import { makeSetlist } from './builders.ts'

const sent = (setlist: Setlist) => sharedRecord('setlist', setlist) as SpaceSetlist
const received = (record: SpaceSetlist, previous?: Setlist) =>
  localRecord('setlist', record, previous) as Setlist

describe('the note on a setlist', () => {
  it('goes in the body, and comes back as the setlist’s', () => {
    const record = sent(makeSetlist({ note: ' Practice at 9 ' }))
    assert.equal(record.body.note, 'Practice at 9')
    assert.equal(received(record).note, 'Practice at 9')
  })

  it('is not sent when there is none, or once it is taken off', () => {
    assert.equal('note' in sent(makeSetlist()).body, false)
    const had = received(sent(makeSetlist({ note: 'Practice at 9' })))
    const record = sent({ ...had, note: '' })
    assert.equal('note' in record.body, false)
    assert.equal(setlistNote(received(record, { ...had, note: '' })), '')
  })

  it('is kept by a copy that an older version of the app stored, which knew it only as unknown metadata', () => {
    const { note: _note, ...older } = received(sent(makeSetlist({ note: 'Practice at 9' })))
    assert.equal(setlistNote(older as Setlist), 'Practice at 9')
    const record = sent({ ...older, name: 'Renamed' } as Setlist)
    assert.equal(record.body.note, 'Practice at 9')
  })

  it('is nothing when it is not text', () => {
    assert.equal(setlistNote({ spaceDataBody: { note: { text: 'x' } } }), '')
    const record = sent(makeSetlist())
    assert.equal(received({ ...record, body: { note: 4 } }).note, undefined)
  })

  it('is said to have changed', () => {
    assert.deepEqual(
      describeSetlistChange(makeSetlist(), makeSetlist({ note: 'New' }), () => ''),
      ['note changed']
    )
    assert.deepEqual(
      describeSetlistChange(makeSetlist(), makeSetlist({ note: '' }), () => ''),
      []
    )
  })
})
