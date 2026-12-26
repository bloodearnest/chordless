import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SongRecord } from '../src/js/data-types.ts'
import { badgeOf, describeNumber, describeUse, nameOf, viewsOf } from '../src/js/version-views.ts'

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
  it('has the lead sheet views where it has a lead sheet, whatever the chart says, and none where it has none', () => {
    assert.deepEqual(viewsOf(true), { sheet: true })
    assert.deepEqual(viewsOf(false), { sheet: false })
  })
})

describe('badgeOf and a result of another shape', () => {
  it('reads sections that are not a list, or not numbers, as no difference', () => {
    assert.equal(badgeOf(song({ detection: { sections: 'none' } }), true, []), 'matches')
    assert.equal(
      badgeOf(song({ detection: { sections: [null, { differences: 'x' }] } }), true, []),
      'matches'
    )
    assert.equal(
      badgeOf(song({ detection: { sections: [{ differences: 1 }] } }), true, []),
      'songselect'
    )
    assert.equal(badgeOf(song({ detection: { key: false } }), true, []), 'songselect')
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

describe('nameOf', () => {
  const sheet = song({
    uuid: 'b',
    importSource: 'songselect-lead-sheet',
    isDefault: false,
    variantLabel: 'SongSelect Leadsheet',
  })

  it('calls a SongSelect version "SongSelect", and its ChordPro "SongSelect ChordPro" beside one made from the lead sheet', () => {
    const own = song({ variantLabel: 'Original' })
    assert.equal(nameOf(own, [own]), 'SongSelect')
    assert.equal(nameOf(song({ variantLabel: '' }), [own]), 'SongSelect')
    assert.equal(nameOf(own, [own, song({ uuid: 'c', variantLabel: 'Acoustic' })]), 'SongSelect')
    assert.equal(nameOf(own, [own, sheet]), 'SongSelect ChordPro')
  })

  it('keeps a name the person gave, and leaves other versions as they are', () => {
    const named = song({ variantLabel: 'Acoustic' })
    assert.equal(nameOf(named, [named, sheet]), 'Acoustic')
    assert.equal(nameOf(sheet, [sheet]), sheet.variantLabel)
    const manual = song({ variantLabel: 'Original', importSource: 'manual' })
    assert.equal(nameOf(manual, [manual]), 'Original')
    assert.equal(nameOf(song({ variantLabel: '', importSource: 'manual' }), []), 'Original')
  })
})

describe('describeUse', () => {
  const now = new Date(2026, 5, 10)

  it('says when it was last used, when it is next to be, or that it is in no setlist', () => {
    assert.equal(describeUse('2026-05-27', now), 'Last used 2 weeks ago')
    assert.equal(describeUse('2026-06-10', now), 'Last used today')
    assert.equal(describeUse('2026-06-13', now), 'To be used in 3 days')
    assert.equal(describeUse(null, now), 'Not used yet')
    assert.equal(describeUse(undefined, now), '')
  })
})

it('says a CCLI number with who arranged it, where that is known', () => {
  assert.equal(describeNumber({ ccliNumber: '111', arranger: 'A' }), 'CCLI 111, arr. A')
  assert.equal(describeNumber({ ccliNumber: '111', arranger: null }), 'CCLI 111')
})
