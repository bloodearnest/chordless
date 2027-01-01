/** What another device's change to a setlist means for the page showing it (src/js/setlist/changed-setlist.ts). Properties are seeded */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import type { SetlistEntry } from '../src/js/data-types.ts'
import { onlyKeysChanged, placeOfViewed } from '../src/js/setlist/changed-setlist.ts'
import { makeEntry, makeSetlist } from './builders.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 1000),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261228),
}
const song = (id: string, fields: Partial<SetlistEntry> = {}) =>
  makeEntry({ songId: id, songUuid: `uuid-${id}`, key: 'G', ...fields })
const songs = (ids: string) => [...ids].map(id => song(id))

test('the song viewed is where it now is, and the same one of two', () => {
  assert.equal(placeOfViewed(songs('abc'), 1, songs('xabc')), 2)
  assert.equal(placeOfViewed(songs('aba'), 2, songs('acba')), 3)
  assert.equal(placeOfViewed(songs('aba'), 0, songs('caba')), 1)
  // (one of the two was taken out: the one there is)
  assert.equal(placeOfViewed(songs('aba'), 2, songs('ba')), 1)
  assert.equal(placeOfViewed(songs('abc'), 1, songs('ac')), -1)
  // (the overview)
  assert.equal(placeOfViewed(songs('abc'), -1, songs('abc')), -1)
})

const idsArb = fc.array(fc.constantFrom('a', 'b', 'c', 'd'), { maxLength: 7 })

test('wherever it is, it is that song, and one that nothing was done to is where it was', async () => {
  await fc.assert(
    fc.property(idsArb, idsArb, fc.nat(6), (was, now, index) => {
      const [before, after] = [was, now].map(ids => ids.map(id => song(id))) as [SetlistEntry[], SetlistEntry[]] // biome-ignore format: one line
      const place = placeOfViewed(before, index, after)
      const viewed = was[index]
      if (viewed && now.includes(viewed)) assert.equal(now[place], viewed)
      else assert.equal(place, -1)
      if (viewed) assert.equal(placeOfViewed(before, index, before), index)
    }),
    params
  )
})

test('only keys changed: which, and not where a tempo, a song or the order did, or a song is the person’s alone', () => {
  const before = makeSetlist({ songs: songs('abc') })
  const change = (fields: Partial<SetlistEntry>, ids = 'abc') =>
    makeSetlist({ songs: [...ids].map(id => song(id, id === 'b' ? fields : {})) })
  assert.deepEqual(onlyKeysChanged(before, change({ key: 'A' })), [1])
  assert.equal(onlyKeysChanged(before, change({})), null)
  assert.equal(onlyKeysChanged(before, change({ key: 'A', tempo: 71 })), null)
  assert.equal(onlyKeysChanged(before, change({ key: 'A' }, 'bac')), null)
  assert.equal(onlyKeysChanged(before, change({ key: 'A' }, 'abcd')), null)
  assert.equal(onlyKeysChanged(before, change({ key: 'A' }, 'ab')), null)
  assert.equal(onlyKeysChanged(before, change({ key: 'A', local: true })), null)
  const alone = makeSetlist({ songs: [...songs('ab'), song('c', { local: true })] })
  assert.equal(onlyKeysChanged(alone, change({ key: 'A' })), null)
})
