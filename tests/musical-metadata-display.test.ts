import { expect, fixture, html } from '@open-wc/testing'
import type { CapoSelector } from '../src/components/capo-selector.ts'
import '../src/components/capo-selector.ts'
import type { KeySelector } from '../src/components/key-selector.ts'
import '../src/components/key-selector.ts'
import type { MusicalMetadataDisplay } from '../src/components/musical-metadata-display.ts'
import '../src/components/musical-metadata-display.ts'
import { must } from './must.ts'

const { describe, it } = window

describe('musical-metadata-display', () => {
  async function show(set: Partial<MusicalMetadataDisplay> = {}) {
    const display = await fixture<MusicalMetadataDisplay>(
      html`<musical-metadata-display>
        <key-selector slot="key" popup-only edit-mode .keys=${['G', 'A']} .value=${'A'} .originalKey=${'G'} who="everyone"></key-selector>
        <capo-selector slot="capo" popup-only edit-mode who="you"></capo-selector>
      </musical-metadata-display>`
    )
    Object.assign(display, set)
    await display.updateComplete
    return display
  }
  const all = (display: MusicalMetadataDisplay, selector: string) =>
    Array.from(must(display.shadowRoot).querySelectorAll<HTMLElement>(selector))
  const words = (elements: HTMLElement[]) =>
    elements.map(element => element.textContent?.replace(/\s+/g, ' ').trim())
  const items = (display: MusicalMetadataDisplay) => words(all(display, '.meta-item'))
  const button = (display: MusicalMetadataDisplay, control: string) =>
    must(all(display, `[data-control="${control}"]`)[0])
  const CHANGEABLE = ['key', 'tempo', 'pitch', 'capo'] as MusicalMetadataDisplay['changeable']
  const SONG = { keyValue: 'G', bpm: 90, timeSignature: '3/4' }

  it('shows what is known of the song, the capo beside the key', async () => {
    expect(items(await show({ ...SONG, capoValue: 2, tuning: 1, instrument: 'E♭' }))).to.deep.equal(
      ['Key: G', 'Capo: 2', 'Tuning: E♭ standard (-1)', 'Instrument: E♭', 'Time: 3/4', 'BPM: 90']
    )
  })

  it('leaves out what is not known, and the capo when there is none', async () => {
    expect(items(await show())).to.deep.equal([])
    expect(items(await show({ keyValue: 'D', capoValue: 0 }))).to.deep.equal(['Key: D'])
    expect(items(await show({ timeSignature: '6/8' }))).to.deep.equal(['Time: 6/8'])
  })

  it('is to read, and has no button, outside edit mode, or for what the person may not change', async () => {
    const display = await show({ ...SONG, changeable: CHANGEABLE })
    expect(all(display, 'button')).to.deep.equal([])
    Object.assign(display, { editMode: true, changeable: ['capo'] })
    await display.updateComplete
    expect(words(all(display, 'button'))).to.deep.equal(['Capo: 0'])
  })

  it('has a button for each thing that can be changed, in edit mode, also where there is none yet', async () => {
    const display = await show({ keyValue: 'G', changeable: CHANGEABLE, editMode: true })
    expect(words(all(display, 'button'))).to.deep.equal([
      'Key: G',
      'Capo: 0',
      'Instrument: Concert',
      'BPM: –',
    ])
    await expect(display).to.be.accessible()
  })

  it('is close together to read, and nothing moves or changes its width when edit mode is turned on', async () => {
    const display = await show({ ...SONG, capoValue: 2, changeable: CHANGEABLE.slice(0, 2) })
    const sides = (selector: string) =>
      all(display, selector).map(each => {
        const { left, right } = each.getBoundingClientRect()
        return { left: Math.round(left * 2) / 2, right: Math.round(right * 2) / 2 }
      })
    const values = sides('.meta-value')
    const labels = sides('.meta-label')
    for (const [at, { left }] of labels.slice(1).entries())
      expect(left - must(values[at]).right).to.be.within(8, 15)
    const read = [values, labels, sides('.meta-item')]
    display.editMode = true
    await display.updateComplete
    expect(all(display, 'button')).to.have.length(2)
    expect([sides('.meta-value'), sides('.meta-label'), sides('.meta-item')]).to.deep.equal(read)
  })

  it('marks the key and the tempo, by an edge and in words, where they are changed for everyone', async () => {
    const display = await show({ ...SONG, changeable: CHANGEABLE, editMode: true, everyone: true })
    expect(
      all(display, '.for-everyone').map(each => each.getAttribute('aria-label'))
    ).to.deep.equal(['Key: G, for everyone', 'BPM: 90, for everyone'])
    expect(button(display, 'capo').getAttribute('aria-label')).to.equal('Capo: 0')
  })

  it('opens what changes each under its button, which says who has the change', async () => {
    const display = await show({ ...SONG, changeable: CHANGEABLE, editMode: true })
    const capo = must(display.querySelector<CapoSelector>('capo-selector'))
    button(display, 'capo').click()
    const dialog = must(capo.shadowRoot?.querySelector('dialog'))
    expect(dialog.open).to.equal(true)
    expect(dialog.querySelector('.who')?.textContent).to.equal('Just you')
    expect(capo.shadowRoot?.querySelector('.picker-button')).to.equal(null)
    dialog.close()
    // (nothing is slotted in for the tempo here: nothing opens)
    button(display, 'tempo').click()
  })

  it('offers the way back to the song’s own key over the others, where another is in use', async () => {
    const display = await show({ ...SONG, changeable: CHANGEABLE, editMode: true })
    const picker = must(display.querySelector<KeySelector>('key-selector'))
    const chosen: string[] = []
    picker.addEventListener('key-selector:change', event => chosen.push(event.value))
    button(display, 'key').click()
    const back = () => picker.shadowRoot?.querySelector<HTMLElement>('.back')
    expect(back()?.textContent?.trim()).to.equal('Back to G')
    must(back()).click()
    expect(chosen).to.deep.equal(['G'])
    picker.value = 'G'
    await picker.updateComplete
    expect(back()).to.equal(null)
  })
})
