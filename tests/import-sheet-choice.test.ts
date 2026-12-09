import { expect, fixture, html } from '@open-wc/testing'
import { render } from 'lit'
import type { ImportItem } from '../src/components/import-duplicates.ts'
import { isUndecided, renderSheetChoice } from '../src/components/import-sheet-choice.ts'
import type { SongRecord } from '../src/js/data-types.ts'
import type { SheetAnalysis } from '../src/js/lead-sheet-import.ts'
import '../src/components/chart-diff.ts'

const { describe, it } = window

const analysis = (over: Partial<SheetAnalysis> = {}): SheetAnalysis =>
  ({
    musicxml: '<score-partwise/>',
    derived: {} as SheetAnalysis['derived'],
    differing: ['Verse 1', 'Bridge'],
    otherKey: false,
    differs: true,
    unchanged: false,
    had: false,
    preview: '{title: Holy}\n[C]Holy',
    ...over,
  }) as SheetAnalysis

const item = (over: Partial<ImportItem> = {}): ImportItem => ({
  song: { title: 'Holy' } as SongRecord,
  chordproText: '{title: Holy}\n[C]Holy is',
  isDuplicate: false,
  choice: null,
  decision: { analysis: analysis(), pick: 'both' },
  ...over,
})

describe('import-sheet-choice', () => {
  it('says a song has a choice to make until it is made', () => {
    expect(isUndecided(item())).to.equal(true)
    expect(
      isUndecided(item({ decision: { analysis: analysis(), pick: 'both', done: true } }))
    ).to.equal(false)
    expect(isUndecided(item({ decision: undefined }))).to.equal(false)
  })

  it('names the sections that differ, shows both side by side, and offers the three choices with both first', async () => {
    const calls: string[] = []
    const holder = await fixture<HTMLElement>(html`<div></div>`)
    render(
      renderSheetChoice(item(), 0, {
        pick: (_item, pick) => calls.push(`pick ${pick}`),
        apply: () => calls.push('apply'),
      }),
      holder
    )
    const text = holder.textContent?.replace(/\s+/g, ' ') ?? ''
    expect(text).to.contain(
      'Lead sheet: updated. It does not match the ChordPro chart in Verse 1, Bridge.'
    )
    expect(text).to.contain('The lead sheet is not saved until you choose.')
    expect(holder.querySelector('chart-diff')).to.exist
    expect((holder.querySelector('.sheet-pick-both') as HTMLInputElement).checked).to.equal(true)
    ;(holder.querySelector('.sheet-pick-sheet') as HTMLInputElement).dispatchEvent(
      new Event('change')
    )
    ;(holder.querySelector('.apply-sheet') as HTMLButtonElement).click()
    expect(calls).to.deep.equal(['pick sheet', 'apply'])
  })

  it('says it replaces what the library has, for a song it has', async () => {
    const holder = await fixture<HTMLElement>(html`<div></div>`)
    render(
      renderSheetChoice(item({ isDuplicate: true }), 0, { pick: () => {}, apply: () => {} }),
      holder
    )
    expect(holder.textContent).to.contain('This replaces what the library has for this song now.')
  })
})
