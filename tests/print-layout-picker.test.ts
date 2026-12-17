import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/print-layout-picker.ts'
import {
  layoutName,
  PrintLayoutChangeEvent,
  type PrintLayoutPicker,
} from '../src/components/print-layout-picker.ts'

const { describe, it } = window

describe('print-layout-picker', () => {
  const show = () => fixture<PrintLayoutPicker>(html`<print-layout-picker></print-layout-picker>`)
  const radios = (picker: PrintLayoutPicker) =>
    Array.from(picker.shadowRoot?.querySelectorAll<HTMLInputElement>('input[type=radio]') ?? [])

  it('offers the three layouts, as a picture each, named for a screen reader', async () => {
    const picker = await show()
    expect(radios(picker).map(radio => radio.getAttribute('aria-label'))).to.deep.equal([
      'Portrait, 1 column',
      'Portrait, 2 columns',
      'Landscape, 2 columns',
    ])
    // (a picture each, which says nothing to a screen reader: its name is the radio's)
    expect(picker.shadowRoot?.querySelectorAll('label.card svg')).to.have.length(3)
    expect(picker.shadowRoot?.querySelector('svg')?.getAttribute('aria-hidden')).to.equal('true')
  })

  it('starts on portrait with two columns, and says so', async () => {
    const picker = await show()
    expect(radios(picker).map(radio => radio.checked)).to.deep.equal([false, true, false])
    expect(picker.shadowRoot?.querySelector('.caption')?.textContent).to.equal(
      'Portrait, 2 columns'
    )
  })

  it('draws the page tall or wide, and one column of lines or two', async () => {
    const picker = await show()
    const pages = Array.from(picker.shadowRoot?.querySelectorAll('label.card') ?? []).map(card => {
      const page = card.querySelector('rect')
      const lines = card.querySelectorAll('line:not(.title)')
      return {
        tall: Number(page?.getAttribute('height')) > Number(page?.getAttribute('width')),
        lines: lines.length,
      }
    })
    // (portrait has more rows than landscape, and two columns twice the lines of one)
    expect(pages.map(page => page.tall)).to.deep.equal([true, true, false])
    expect(pages[1].lines).to.equal(pages[0].lines * 2)
  })

  it('says which was chosen, as an event, and shows what it is given', async () => {
    const picker = await show()
    let chosen: PrintLayoutChangeEvent | undefined
    picker.addEventListener(PrintLayoutChangeEvent.type, event => {
      chosen = event as PrintLayoutChangeEvent
    })
    radios(picker)[2].click()
    expect(chosen?.layout).to.deep.equal({ landscape: true, columns: 2 })

    picker.layout = { landscape: true, columns: 2 }
    await picker.updateComplete
    expect(radios(picker).map(radio => radio.checked)).to.deep.equal([false, false, true])
    expect(picker.shadowRoot?.querySelector('.caption')?.textContent).to.equal(
      'Landscape, 2 columns'
    )
  })

  it('has no landscape in one column: a line the width of a wide page is too long to read', async () => {
    const picker = await show()
    expect(
      radios(picker)
        .map(radio => radio.getAttribute('aria-label'))
        .filter(name => name?.startsWith('Landscape'))
    ).to.deep.equal(['Landscape, 2 columns'])
  })

  it('names a layout in words', () => {
    expect(layoutName({ landscape: false, columns: 1 })).to.equal('Portrait, 1 column')
    expect(layoutName({ landscape: true, columns: 2 })).to.equal('Landscape, 2 columns')
  })
})
