import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/setlist-print-dialog.ts'
import {
  PrintRequestEvent,
  type SetlistPrintDialog,
} from '../src/components/setlist-print-dialog.ts'

const { describe, it } = window

const CHOICES = [
  { songIndex: 0, title: 'Amazing', hasSheet: true },
  { songIndex: 1, title: 'Holy', hasSheet: false },
]

describe('setlist-print-dialog', () => {
  async function show(set: Partial<SetlistPrintDialog> = { choices: CHOICES }) {
    const dialog = await fixture<SetlistPrintDialog>(
      html`<setlist-print-dialog></setlist-print-dialog>`
    )
    Object.assign(dialog, set)
    dialog.show()
    await dialog.updateComplete
    return dialog
  }
  const selects = (dialog: SetlistPrintDialog) =>
    Array.from(dialog.shadowRoot?.querySelectorAll<HTMLSelectElement>('select') ?? [])
  const button = (dialog: SetlistPrintDialog) =>
    dialog.shadowRoot?.querySelector('button.primary') as HTMLButtonElement

  it('starts with every part of every song, as lyrics and chords', async () => {
    const dialog = await show()
    const radios = dialog.shadowRoot?.querySelectorAll<HTMLInputElement>('input[type=radio]')
    expect(radios?.[0].checked).to.equal(true)
    expect(selects(dialog).map(select => select.value)).to.deep.equal(['both', 'both'])
  })

  it('offers the lead sheet only for a song that has one', async () => {
    const dialog = await show()
    const sheet = (select: HTMLSelectElement) =>
      (select.querySelector('option[value=sheet]') as HTMLOptionElement).disabled
    expect(selects(dialog).map(sheet)).to.deep.equal([false, true])
  })

  it('asks to print with what was chosen for each song', async () => {
    const dialog = await show()
    selects(dialog)[0].value = 'sheet'
    selects(dialog)[0].dispatchEvent(new Event('change'))
    selects(dialog)[1].value = 'chords'
    selects(dialog)[1].dispatchEvent(new Event('change'))
    let asked: PrintRequestEvent | undefined
    dialog.addEventListener(PrintRequestEvent.type, event => {
      asked = event as PrintRequestEvent
    })
    button(dialog).click()
    expect(asked?.mode).to.equal('everything')
    expect(asked?.contents).to.deep.equal({ 0: 'sheet', 1: 'chords' })
  })

  it('asks for black and white when it is ticked, and is unticked each time it is opened', async () => {
    const dialog = await show()
    const box = () => dialog.shadowRoot?.querySelector('input[type=checkbox]') as HTMLInputElement
    expect(box().checked).to.equal(false)
    box().click()
    let asked: PrintRequestEvent | undefined
    dialog.addEventListener(PrintRequestEvent.type, event => {
      asked = event as PrintRequestEvent
    })
    button(dialog).click()
    expect(asked?.blackAndWhite).to.equal(true)
    dialog.close()
    dialog.show()
    await dialog.updateComplete
    expect(box().checked).to.equal(false)
    button(dialog).click()
    expect(asked?.blackAndWhite).to.equal(false)
  })

  it('as shown now: no choices for each song, and asks for it', async () => {
    const dialog = await show()
    const asShown = dialog.shadowRoot?.querySelectorAll<HTMLInputElement>('input[type=radio]')[1]
    asShown?.click()
    await dialog.updateComplete
    expect(selects(dialog)).to.have.length(0)
    let mode = ''
    dialog.addEventListener(PrintRequestEvent.type, event => {
      mode = (event as PrintRequestEvent).mode
    })
    button(dialog).click()
    expect(mode).to.equal('as-set')
  })

  it('starts again each time it is opened', async () => {
    const dialog = await show()
    selects(dialog)[0].value = 'lyrics'
    selects(dialog)[0].dispatchEvent(new Event('change'))
    dialog.shadowRoot?.querySelectorAll<HTMLInputElement>('input[type=radio]')[1].click()
    dialog.close()
    dialog.show()
    await dialog.updateComplete
    expect(selects(dialog).map(select => select.value)).to.deep.equal(['both', 'both'])
  })

  it('waits while the pages are got ready, and says so with no songs', async () => {
    const dialog = await show()
    dialog.busy = true
    await dialog.updateComplete
    expect(button(dialog).disabled).to.equal(true)
    const empty = await show({ choices: [] })
    expect(empty.shadowRoot?.querySelector('button.primary')).to.equal(null)
  })

  it('where the device cannot print, makes a PDF first and shares it with the next tap, until a choice changes', async () => {
    const dialog = await show({ choices: CHOICES, pdfApp: true })
    expect(button(dialog).textContent?.trim()).to.equal('Make PDF')
    // (no symbol until there is something to share)
    expect(button(dialog).querySelector('app-icon')).to.equal(null)
    expect(dialog.shadowRoot?.querySelector('section p')?.textContent).to.contain('makes a PDF')
    // (said plainly: no lead sheets, and not offered, though the song has one)
    expect(dialog.shadowRoot?.querySelector('section p')?.textContent).to.contain(
      'does not support printing lead sheets, only ChordPro charts'
    )
    expect(dialog.shadowRoot?.textContent).to.not.contain('A song shown as its lead sheet')
    expect(
      selects(dialog).map(
        select => select.querySelector<HTMLOptionElement>('option[value=sheet]')?.disabled
      )
    ).to.deep.equal([true, true])
    const asked: boolean[] = []
    dialog.addEventListener(PrintRequestEvent.type, event => {
      asked.push((event as PrintRequestEvent).share)
    })
    button(dialog).click()
    // (the page makes it, and says so)
    dialog.pdfReady = true
    await dialog.updateComplete
    expect(button(dialog).textContent?.trim()).to.equal('Share PDF')
    // (with iOS's share symbol, the one people know the share sheet by)
    expect(button(dialog).querySelector('app-icon')?.getAttribute('name')).to.equal('share-up')
    button(dialog).click()
    expect(asked).to.deep.equal([false, true])

    // (what it holds is for what was chosen: a change is a PDF to make again)
    selects(dialog)[0].value = 'lyrics'
    selects(dialog)[0].dispatchEvent(new Event('change'))
    await dialog.updateComplete
    expect(dialog.pdfReady).to.equal(false)
    expect(button(dialog).textContent?.trim()).to.equal('Make PDF')
    dialog.pdfReady = true
    dialog.shadowRoot?.querySelector<HTMLInputElement>('input[type=checkbox]')?.click()
    expect(dialog.pdfReady).to.equal(false)
    dialog.pdfReady = true
    dialog.shadowRoot?.querySelectorAll<HTMLInputElement>('input[type=radio]')[1].click()
    expect(dialog.pdfReady).to.equal(false)
    dialog.pdfReady = true
    dialog.close()
    dialog.show()
    expect(dialog.pdfReady).to.equal(false)
  })

  it('where a browser prints, never offers to share', async () => {
    const dialog = await show({ choices: CHOICES, pdfReady: true })
    expect(button(dialog).textContent?.trim()).to.equal('Print')
    let share: boolean | undefined
    dialog.addEventListener(PrintRequestEvent.type, event => {
      share = (event as PrintRequestEvent).share
    })
    button(dialog).click()
    expect(share).to.equal(false)
  })
})
