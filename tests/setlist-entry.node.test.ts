/** Putting a song in a setlist (setlist-entry.ts): the key and tempo it goes in with are the setlist's own from then */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SongRecord } from '../src/js/data-types.ts'
import { appendSong } from '../src/js/setlist/setlist-entry.ts'
import { makeSetlist, makeSong } from './builders.ts'

describe('a song that is put in a setlist', () => {
  const keyOf = (song: Parameters<typeof makeSong>[0], key: string | null) => {
    const setlist = makeSetlist()
    appendSong(setlist, makeSong(song) as SongRecord, { key })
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

  it('goes in at the tempo it was given, else the library’s: its own, else its chart’s', () => {
    const tempoOf = (song: Parameters<typeof makeSong>[0], tempo?: number | null) => {
      const setlist = makeSetlist()
      appendSong(setlist, makeSong(song) as SongRecord, { key: 'G', tempo })
      return setlist.songs[0]?.tempo
    }
    assert.equal(tempoOf({ tempo: 90, originalTempo: 80 }, 100), 100)
    assert.equal(tempoOf({ tempo: 90, originalTempo: 80 }), 90)
    assert.equal(tempoOf({ tempo: null, originalTempo: 80 }, null), 80)
    assert.equal(tempoOf({ tempo: null, originalTempo: null }), null)
  })

  it('has none where the song has none', () => {
    assert.equal(keyOf({ key: null, originalKey: null }, null), null)
  })
})
