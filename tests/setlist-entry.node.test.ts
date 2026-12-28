/** Putting a song in a setlist (setlist-entry.ts): the key it goes in is the setlist's own from then */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { appendSong } from '../src/js/setlist-entry.ts'
import { makeSetlist, makeSong } from './builders.ts'

describe('a song that is put in a setlist', () => {
  const keyOf = (song: Parameters<typeof makeSong>[0], key: string | null) => {
    const setlist = makeSetlist()
    appendSong(setlist, makeSong(song), { key })
    return setlist.songs[0]?.key
  }

  it('goes in the key it was chosen in', () => {
    assert.equal(keyOf({ key: 'G', originalKey: 'G' }, 'D'), 'D')
  })

  it('has the library’s key copied where none was chosen: its own, else its chart’s', () => {
    assert.equal(keyOf({ key: 'A', originalKey: 'G' }, null), 'A')
    assert.equal(keyOf({ key: null, originalKey: 'G' }, null), 'G')
    assert.equal(keyOf({ key: 'A', originalKey: 'G' }, ''), 'A')
  })

  it('has none where the song has none', () => {
    assert.equal(keyOf({ key: null, originalKey: null }, null), null)
  })
})
