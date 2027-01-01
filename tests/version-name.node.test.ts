/** What a version of a song is called (src/js/library/version-name.ts) */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { givenName, kindOf, type Named, nameOf, saidOf } from '../src/js/library/version-name.ts'

const version = (over: Partial<Named> = {}): Named => ({
  isDefault: false,
  versionLabel: 'Original',
  importSource: 'songselect',
  ccliNumber: '1',
  ...over,
})
const SHEET = { importSource: 'songselect-lead-sheet' }

describe('givenName', () => {
  it('is what a person called it, and nothing for what the app has stored where nobody did', () => {
    assert.equal(givenName({ versionLabel: ' Acoustic ' }), 'Acoustic')
    assert.equal(givenName({ versionLabel: 'SongSelect Leadsheet (Traditional)' }), 'SongSelect Leadsheet (Traditional)') // biome-ignore format: one line
    for (const versionLabel of ['Original', 'SongSelect Leadsheet', '', ' ', null, undefined])
      assert.equal(givenName({ versionLabel }), '')
  })
})

it('is a lead sheet where it was made from one, and else a ChordPro, wherever it is from', () => {
  assert.equal(kindOf(SHEET), 'Lead sheet')
  for (const importSource of ['songselect', 'file', '', null])
    assert.equal(kindOf({ importSource }), 'ChordPro')
})

describe('nameOf and saidOf', () => {
  const main = version({ ...SHEET, isDefault: true, arranger: 'A' })
  const named = (song: Named, all = [main, song]) => [nameOf(song, all), saidOf(song, all)]

  it('are the name it was given, and for the default with none that it is the default', () => {
    assert.deepEqual(named(main, [main]), ['Default', 'the default'])
    assert.deepEqual(named(version({ versionLabel: 'Acoustic' })), ['Acoustic', '“Acoustic”'])
    const both = version({ isDefault: true, versionLabel: 'Traditional' })
    assert.deepEqual(named(both, [both]), ['Traditional', '“Traditional”'])
  })

  it('are of what tells another from the default: who arranged it, its CCLI number, or its kind', () => {
    assert.equal(nameOf(version({ arranger: 'B', ccliNumber: '2' }), [main]), 'Arr. B')
    assert.equal(nameOf(version({ arranger: 'A', ccliNumber: '2' }), [main]), 'CCLI 2')
    assert.deepEqual(named(version({ arranger: 'A' })), ['ChordPro', '“ChordPro”'])
    // (with no default left, all it has is its own)
    assert.equal(nameOf(version({ arranger: 'A' }), []), 'Arr. A')
    assert.equal(nameOf(version({ ccliNumber: null }), []), 'ChordPro')
  })

  it('say the kind too of two that would be called the same', () => {
    const chart = version({ versionLabel: 'Youth' })
    const sheet = version({ ...SHEET, versionLabel: 'Youth' })
    const all = [main, chart, sheet]
    assert.deepEqual(named(chart, all), ['Youth (ChordPro)', '“Youth (ChordPro)”'])
    assert.equal(nameOf(sheet, all), 'Youth (Lead sheet)')
    const plain = [main, version(), version()]
    assert.equal(nameOf(plain[1] as Named, plain), 'ChordPro')
  })

  it('do not call a deleted one the default, though it was', () => {
    const gone = version({ ...SHEET, isDefault: true, deletedAt: '2026-12-26' })
    assert.deepEqual(named(gone), ['Lead sheet', '“Lead sheet”'])
  })
})
