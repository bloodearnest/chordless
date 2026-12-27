import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/setlist-print-dialog.ts'
import {
  PrintLayoutChangeEvent,
  type PrintLayoutPicker,
} from '../src/components/print-layout-picker.ts'
import {
  PrintRequestEvent,
  type SetlistPrintDialog,
} from '../src/components/setlist-print-dialog.ts'

const { describe, it } = window

const CHOICES = [
  { songIndex: 0, title: 'Amazing', hasSheet: true, capo: 0 },
  { songIndex: 1, title: 'Holy', hasSheet: false, capo: 0 },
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

  it('says why a song cannot print as its lead sheet', async () => {
    const dialog = await show()
    expect(selects(dialog).map(select => select.title)).to.deep.equal([
      '',
      'No lead sheet for this song',
    ])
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
    const box = () =>
      Array.from(dialog.shadowRoot?.querySelectorAll('label.check') ?? [])
        .find(label => label.textContent?.includes('Black and white'))
        ?.querySelector('input') as HTMLInputElement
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

  it('offers to leave out what is not sung only where a song printed has a section that is not, ticked each time it is opened', async () => {
    const cut = [CHOICES[0], { ...CHOICES[1], notSung: true }]
    const dialog = await show({ choices: cut })
    const box = () =>
      Array.from(dialog.shadowRoot?.querySelectorAll('label.check') ?? [])
        .find(label => label.textContent?.includes('not sung'))
        ?.querySelector('input')
    expect(box()?.checked).to.equal(true)
    dialog.pdfReady = true
    box()?.click()
    // (a PDF made with them is not the one asked for now)
    expect(dialog.pdfReady).to.equal(false)
    let asked: PrintRequestEvent | undefined
    dialog.addEventListener(PrintRequestEvent.type, event => {
      asked = event as PrintRequestEvent
    })
    button(dialog).click()
    expect(asked?.notSung).to.equal(false)
    dialog.close()
    dialog.show()
    await dialog.updateComplete
    expect(box()?.checked).to.equal(true)
    dialog._leave(1, true)
    await dialog.updateComplete
    expect(box()).to.equal(undefined)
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
    dialog.shadowRoot?.querySelector<HTMLInputElement>('label.check input')?.click()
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

  describe('the page layout', () => {
    const picker = (dialog: SetlistPrintDialog) =>
      dialog.shadowRoot?.querySelector('print-layout-picker') as PrintLayoutPicker
    const asked = (dialog: SetlistPrintDialog) => {
      const events: PrintRequestEvent[] = []
      dialog.addEventListener(PrintRequestEvent.type, event => {
        events.push(event as PrintRequestEvent)
      })
      return events
    }

    it('starts on portrait and two columns, and asks for them', async () => {
      const dialog = await show()
      expect(picker(dialog).layout).to.deep.equal({ landscape: false, columns: 2 })
      const events = asked(dialog)
      button(dialog).click()
      expect(events[0].layout).to.deep.equal({ landscape: false, columns: 2 })
    })

    it('asks for what was chosen, and starts again each time it is opened', async () => {
      const dialog = await show()
      picker(dialog).dispatchEvent(new PrintLayoutChangeEvent({ landscape: true, columns: 2 }))
      await dialog.updateComplete
      expect(picker(dialog).layout).to.deep.equal({ landscape: true, columns: 2 })
      const events = asked(dialog)
      button(dialog).click()
      expect(events[0].layout).to.deep.equal({ landscape: true, columns: 2 })

      dialog.close()
      dialog.show()
      await dialog.updateComplete
      expect(picker(dialog).layout).to.deep.equal({ landscape: false, columns: 2 })
    })

    it('makes the PDF again when the layout changes', async () => {
      const dialog = await show({ choices: CHOICES, pdfApp: true })
      dialog.pdfReady = true
      picker(dialog).dispatchEvent(new PrintLayoutChangeEvent({ landscape: false, columns: 1 }))
      expect(dialog.pdfReady).to.equal(false)
    })
  })

  describe('which songs, and the capo', () => {
    const picks = (dialog: SetlistPrintDialog) =>
      Array.from(
        dialog.shadowRoot?.querySelectorAll<HTMLInputElement>('.song input[type=checkbox]') ?? []
      )
    const count = (dialog: SetlistPrintDialog) =>
      dialog.shadowRoot?.querySelector('summary .count')?.textContent?.trim()
    const capoBox = (dialog: SetlistPrintDialog) =>
      Array.from(dialog.shadowRoot?.querySelectorAll('label.check') ?? [])
        .find(label => label.textContent?.includes('capo'))
        ?.querySelector('input') as HTMLInputElement | undefined
    const asked = (dialog: SetlistPrintDialog) => {
      const events: PrintRequestEvent[] = []
      dialog.addEventListener(PrintRequestEvent.type, event => {
        events.push(event as PrintRequestEvent)
      })
      return events
    }
    const WITH_CAPO = [
      { songIndex: 0, title: 'Amazing', hasSheet: false, capo: 3 },
      { songIndex: 1, title: 'Holy', hasSheet: false, capo: 0 },
      { songIndex: 2, title: 'Grace', hasSheet: false, capo: 0 },
    ]

    it('has every song in, and says how many, until one is left out', async () => {
      const dialog = await show({ choices: WITH_CAPO })
      expect(picks(dialog).map(box => box.checked)).to.deep.equal([true, true, true])
      expect(count(dialog)).to.equal('3 of 3')
      const events = asked(dialog)
      button(dialog).click()
      // (all of them: no list is sent)
      expect(events[0].songs).to.equal(null)

      picks(dialog)[1].click()
      await dialog.updateComplete
      expect(count(dialog)).to.equal('2 of 3')
      button(dialog).click()
      expect(events[1].songs).to.deep.equal([0, 2])
    })

    it('puts a song back when it is ticked again', async () => {
      const dialog = await show({ choices: WITH_CAPO })
      picks(dialog)[1].click()
      await dialog.updateComplete
      expect(count(dialog)).to.equal('2 of 3')
      picks(dialog)[1].click()
      await dialog.updateComplete
      expect(count(dialog)).to.equal('3 of 3')
      const events = asked(dialog)
      button(dialog).click()
      expect(events[0].songs).to.equal(null)
    })

    it('has All and None, and cannot print no songs', async () => {
      const dialog = await show({ choices: WITH_CAPO })
      const [all, none] = Array.from(
        dialog.shadowRoot?.querySelectorAll<HTMLButtonElement>('button.link') ?? []
      )
      none.click()
      await dialog.updateComplete
      expect(picks(dialog).map(box => box.checked)).to.deep.equal([false, false, false])
      expect(count(dialog)).to.equal('0 of 3')
      expect(button(dialog).disabled).to.equal(true)
      // (what a left out song prints as is not asked)
      expect(selects(dialog).every(select => select.disabled)).to.equal(true)
      all.click()
      await dialog.updateComplete
      expect(count(dialog)).to.equal('3 of 3')
      expect(button(dialog).disabled).to.equal(false)
    })

    it('starts with every song in again each time it is opened', async () => {
      const dialog = await show({ choices: WITH_CAPO })
      picks(dialog)[0].click()
      dialog.close()
      dialog.show()
      await dialog.updateComplete
      expect(count(dialog)).to.equal('3 of 3')
      expect(picks(dialog).map(box => box.checked)).to.deep.equal([true, true, true])
    })

    it('chooses the songs where each part is printed as it is shown, too (but not what each prints as)', async () => {
      const dialog = await show({ choices: WITH_CAPO })
      dialog.shadowRoot?.querySelectorAll<HTMLInputElement>('input[type=radio]')[1].click()
      await dialog.updateComplete
      expect(selects(dialog)).to.have.length(0)
      picks(dialog)[2].click()
      const events = asked(dialog)
      button(dialog).click()
      expect(events[0].mode).to.equal('as-set')
      expect(events[0].songs).to.deep.equal([0, 1])
    })

    it('offers chords for the capo only where a song that is printed has one, and has them on', async () => {
      const dialog = await show({ choices: WITH_CAPO })
      expect(capoBox(dialog)?.checked).to.equal(true)
      const events = asked(dialog)
      button(dialog).click()
      expect(events[0].useCapo).to.equal(true)

      capoBox(dialog)?.click()
      button(dialog).click()
      expect(events[1].useCapo).to.equal(false)

      // (the song with the capo left out: nothing to choose)
      picks(dialog)[0].click()
      await dialog.updateComplete
      expect(capoBox(dialog)).to.equal(undefined)

      // (and none has a capo: nor with the choices as they are for a setlist with no capo)
      const without = await show({ choices: CHOICES })
      expect(capoBox(without)).to.equal(undefined)
    })

    it('starts with the capo on again each time it is opened', async () => {
      const dialog = await show({ choices: WITH_CAPO })
      capoBox(dialog)?.click()
      dialog.close()
      dialog.show()
      await dialog.updateComplete
      expect(capoBox(dialog)?.checked).to.equal(true)
    })

    it('makes the PDF again when the songs or the capo change', async () => {
      const dialog = await show({ choices: WITH_CAPO, pdfApp: true })
      dialog.pdfReady = true
      picks(dialog)[1].click()
      expect(dialog.pdfReady).to.equal(false)
      dialog.pdfReady = true
      capoBox(dialog)?.click()
      expect(dialog.pdfReady).to.equal(false)
      dialog.pdfReady = true
      dialog.shadowRoot?.querySelectorAll<HTMLButtonElement>('button.link')[1].click()
      expect(dialog.pdfReady).to.equal(false)
    })
  })
})
