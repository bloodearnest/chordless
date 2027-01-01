/** A song's structure in a setlist, set by a leader (song-structure-dialog.ts): where they start, editing it, removing it */
import { expect, fixture, html } from '@open-wc/testing'
import type { SongStructureDialog } from '../src/components/song-structure-dialog.ts'
import '../src/components/song-structure-dialog.ts'
import type { FormDocument } from '../src/js/chart/song-form-document.ts'
import { makeFormSection } from './builders.ts'
import { must } from './must.ts'
import { waitUntil } from './test-helpers.ts'

const { describe, it } = window

const FORM: FormDocument = {
  v: 3,
  made: { chart: 'c', sheet: 's', by: 8 },
  sections: [
    makeFormSection('v', 'Verse', 0),
    makeFormSection('c', 'Chorus', 1),
    makeFormSection('b', 'Bridge', 2),
  ],
  unplaced: [],
  structures: {
    sheet: { steps: ['sv', 'sc', 'sc', 'sb'], sure: true },
    chart: { steps: ['v', 'c', 'b'] },
    edited: null,
  },
  default: { structure: 'sheet', by: 'code' },
  split: null,
}

/** The song with no lead sheet */
const CHART_ONLY: FormDocument = {
  ...FORM,
  structures: { ...FORM.structures, sheet: null },
  default: { structure: 'chart', by: 'code' },
}

describe('song-structure-dialog', () => {
  const open = async (
    structure?: { steps: string[]; from: 'sheet' | 'chart'; edited: boolean },
    form = FORM
  ) => {
    const element = await fixture<SongStructureDialog>(
      html`<song-structure-dialog></song-structure-dialog>`
    )
    const chosen = element.choose({
      title: 'Song',
      form: form as unknown as Record<string, unknown>,
      ...(structure ? { structure } : {}),
    })
    await element.updateComplete
    return { element, chosen }
  }
  const modal = (element: SongStructureDialog) => must(element._modal.value)
  const inside = (element: SongStructureDialog, selector: string) =>
    must(element.shadowRoot?.querySelector<HTMLElement>(selector))
  const editor = (element: SongStructureDialog) =>
    must(element.shadowRoot?.querySelector('structure-editor')?.shadowRoot)
  /** The columns' own shadow root: the structures to start from, and their sections */
  const columns = (element: SongStructureDialog) =>
    must(element.shadowRoot?.querySelector('structure-columns')?.shadowRoot)
  /** Press a button; '[data-structure="…"] ' names a structure's own (slotted under its column) */
  const press = async (element: SongStructureDialog, selector: string) => {
    selector = selector.replace(/^\[data-structure="(\w+)"\] /, '[data-actions="$1"] ')
    inside(element, selector).click()
    await element.updateComplete
    await element.shadowRoot?.querySelector('structure-editor')?.updateComplete
  }

  it('starts a song with none from its lead sheet’s, not from its chart, and gives what was saved', async () => {
    const { element, chosen } = await open()
    expect(modal(element).open).to.equal(true)
    expect(modal(element).getAttribute('heading')).to.equal('Song structure: Song')
    // (the default marked, its sections one a line)
    expect(columns(element).querySelector('[data-structure="sheet"] .default')).to.exist
    expect(
      [...columns(element).querySelectorAll('[data-structure="sheet"] .steps li')].map(li =>
        li.textContent?.replace(/\s+/g, ' ').trim()
      )
    ).to.deep.equal(['VERSE', 'CHORUS ×2', 'BRIDGE'])
    expect(columns(element).querySelectorAll('[data-structure]')).to.have.length(1)
    // (no song structure to remove yet)
    expect(element.shadowRoot?.querySelector('.remove')).to.equal(null)
    await press(element, '[data-structure="sheet"] .start-from')
    const names = () => [...editor(element).querySelectorAll('.name')].map(name => name.textContent)
    expect(names()).to.deep.equal(['VERSE', 'CHORUS', 'BRIDGE'])
    must(editor(element).querySelector<HTMLButtonElement>('li:nth-child(2) .more')).click()
    await element.shadowRoot?.querySelector('structure-editor')?.updateComplete
    must(editor(element).querySelector<HTMLButtonElement>('.save')).click()
    expect(await chosen).to.deep.equal({
      steps: ['sv', 'sc', 'sc', 'sc', 'sb'],
      from: 'sheet',
      edited: true,
    })
    await waitUntil(() => !modal(element).open)
  })

  it('starts a song with no lead sheet from the order suggested from its chart', async () => {
    const { element, chosen } = await open(undefined, CHART_ONLY)
    const shown = [...columns(element).querySelectorAll('[data-structure]')]
    expect(shown.map(column => column.getAttribute('data-structure'))).to.deep.equal(['chart'])
    expect(shown[0]?.querySelector('h4')?.textContent).to.contain('Suggested from the chart')
    await press(element, '[data-structure="chart"] .start-from')
    must(editor(element).querySelector<HTMLButtonElement>('.save')).click()
    expect(await chosen).to.deep.equal({ steps: ['v', 'c', 'b'], from: 'chart', edited: false })
  })

  it('offers the lead sheet’s beside one edited in the library, which is the default', async () => {
    const { element, chosen } = await open(undefined, {
      ...FORM,
      structures: { ...FORM.structures, edited: { steps: ['sc', 'sv'] } },
      default: { structure: 'edited', by: 'person' },
    })
    const starts = [...must(element.shadowRoot).querySelectorAll('.start-from')]
    expect(starts.map(button => button.classList.contains('primary'))).to.deep.equal([true, false])
    await press(element, '[data-structure="sheet"] .start-from')
    must(editor(element).querySelector<HTMLButtonElement>('.save')).click()
    expect(await chosen).to.deep.equal({
      steps: ['sv', 'sc', 'sc', 'sb'],
      from: 'sheet',
      edited: false,
    })
  })

  it('gives no change when cancelled, or closed', async () => {
    const first = await open()
    await press(first.element, '[data-structure="sheet"] .start-from')
    must(editor(first.element).querySelector<HTMLButtonElement>('.cancel')).click()
    expect(await first.chosen).to.equal(undefined)
    const second = await open()
    modal(second.element).close()
    expect(await second.chosen).to.equal(undefined)
  })

  it('edits a structure the song has, chooses another of several, or removes it', async () => {
    const set = { steps: ['sc', 'sv'], from: 'sheet' as const, edited: true }
    const kept = await open(set)
    expect(
      [...editor(kept.element).querySelectorAll('.name')].map(name => name.textContent)
    ).to.deep.equal(['CHORUS', 'VERSE'])
    // (the parts it adds are the sheet's, as its steps are)
    expect(
      [...editor(kept.element).querySelectorAll('select option')].map(option => option.textContent)
    ).to.include.members(['VERSE', 'CHORUS', 'BRIDGE'])
    // (saved as it was: still edited)
    must(editor(kept.element).querySelector<HTMLButtonElement>('.save')).click()
    expect(await kept.chosen).to.deep.equal(set)
    // (the song has one structure in the library: there is no other to choose)
    expect(kept.element.shadowRoot?.querySelector('.again')).to.equal(null)

    const again = await open(set, {
      ...FORM,
      structures: { ...FORM.structures, edited: { steps: ['sc', 'sv'] } },
    })
    await press(again.element, '.again')
    await press(again.element, '[data-structure="sheet"] .start-from')
    must(editor(again.element).querySelector<HTMLButtonElement>('.save')).click()
    expect(await again.chosen).to.deep.equal({
      steps: ['sv', 'sc', 'sc', 'sb'],
      from: 'sheet',
      edited: false,
    })

    const removed = await open(set)
    expect(inside(removed.element, '.note').textContent).to.contain('what was changed here is lost')
    await press(removed.element, '.remove')
    expect(await removed.chosen).to.equal(null)
  })

  it('settles a choice left open when asked again, with no change', async () => {
    const { element, chosen } = await open()
    const next = element.choose({ title: 'Other', form: null })
    expect(await chosen).to.equal(undefined)
    await element.updateComplete
    // (a song with no form: nothing to choose from)
    expect(element.shadowRoot?.querySelector('.start')).to.equal(null)
    modal(element).close()
    expect(await next).to.equal(undefined)
  })
})
