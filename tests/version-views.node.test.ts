import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SongRecord } from '../src/js/data-types.ts'
import { badgeOf, viewsOf } from '../src/js/version-views.ts'

const song = (over: Partial<SongRecord> = {}): SongRecord =>
  ({
    uuid: 'a',
    id: 'ccli-1',
    variantOf: null,
    isDefault: true,
    importSource: 'songselect',
    ...over,
  }) as SongRecord

const clean = { key: true, sections: [{ label: 'Verse 1', differences: 0, variations: 2 }] }

describe('viewsOf', () => {
  it('has no lead sheet views where it has no lead sheet', () => {
    assert.deepEqual(viewsOf(song({ detection: clean }), false), { sheet: false, limited: null })
  })

  it('has them all where it has one that was not checked, or agrees', () => {
    assert.deepEqual(viewsOf(song(), true), { sheet: true, limited: null })
    assert.deepEqual(viewsOf(song({ detection: clean }), true), { sheet: true, limited: null })
  })

  it('says the sections that differ, and the other key', () => {
    const differing = {
      sections: [
        { label: 'Verse 2', differences: 1 },
        { label: 'Bridge', differences: 2 },
        { label: 'Chorus', differences: 0 },
      ],
    }
    assert.deepEqual(viewsOf(song({ detection: differing }), true).limited, {
      otherKey: false,
      sections: ['Verse 2', 'Bridge'],
    })
    assert.deepEqual(viewsOf(song({ detection: { key: false, sections: [] } }), true).limited, {
      otherKey: true,
      sections: [],
    })
  })

  it('reads a result of another shape as nothing to limit', () => {
    assert.deepEqual(viewsOf(song({ detection: { sections: 'none' } }), true).limited, null)
    assert.deepEqual(
      viewsOf(song({ detection: { sections: [{ differences: 'x' }, { differences: 1 }] } }), true)
        .limited,
      { otherKey: false, sections: [''] }
    )
  })
})

describe('badgeOf', () => {
  it('says SongSelect for a SongSelect chart, and that it matches where its lead sheet agrees', () => {
    assert.equal(badgeOf(song(), false, []), 'songselect')
    assert.equal(badgeOf(song(), true, []), 'songselect')
    assert.equal(badgeOf(song({ detection: clean }), true, []), 'matches')
    assert.equal(badgeOf(song({ detection: clean }), false, []), 'songselect')
    assert.equal(badgeOf(song({ detection: { key: false, sections: [] } }), true, []), 'songselect')
  })

  it('says SongSelect for the version made from the lead sheet, and never that it matches (it does by being made from it)', () => {
    const made = song({
      uuid: 'b',
      variantOf: 'a',
      importSource: 'songselect-lead-sheet',
      detection: clean,
    })
    assert.equal(badgeOf(made, true, [song(), made]), 'songselect')
  })

  it('says based on SongSelect for a variant of one, however far back', () => {
    const mine = song({ uuid: 'c', variantOf: 'b', importSource: 'manual' })
    const middle = song({ uuid: 'b', variantOf: 'a', importSource: 'manual' })
    assert.equal(badgeOf(mine, false, [song(), middle, mine]), 'based-on')
    assert.equal(badgeOf(middle, false, [song(), middle, mine]), 'based-on')
  })

  it('says nothing for a version that is not SongSelect’s, nor made from it', () => {
    const own = song({ uuid: 'x', importSource: 'file' })
    assert.equal(badgeOf(own, false, [own]), null)
    const variant = song({ uuid: 'y', variantOf: 'x', importSource: 'manual' })
    assert.equal(badgeOf(variant, false, [own, variant]), null)
    // (a variant of a song that is not there, or one that is its own ancestor)
    assert.equal(
      badgeOf(song({ uuid: 'z', variantOf: 'gone', importSource: 'manual' }), false, []),
      null
    )
    const loop = song({ uuid: 'l', variantOf: 'm', importSource: 'manual' })
    const loop2 = song({ uuid: 'm', variantOf: 'l', importSource: 'manual' })
    assert.equal(badgeOf(loop, false, [loop, loop2]), null)
    // (an origin that is how it arrived is no origin)
    assert.equal(badgeOf(song({ importSource: 'drive' }), false, []), null)
  })
})
