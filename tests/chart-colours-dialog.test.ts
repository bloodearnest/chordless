import { expect, fixture, html } from '@open-wc/testing'
import type { ChartColoursDialog } from '../src/components/chart-colours-dialog.ts'
import { applyAppearance } from '../src/js/settings/appearance.ts'
import {
  getChartColours,
  getFontChoice,
  setChartColours,
  setFontChoice,
} from '../src/js/settings/preferences.ts'
import { ThemeManager, themeManager } from '../src/js/settings/theme-manager.ts'
import { A11Y, suppressConsoleLogs } from './test-helpers.ts'
import '../src/components/chart-colours-dialog.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const KEYS = [
  'chord_tint',
  'chart_colours_light',
  'chart_colours_dark',
  'font_ui',
  'font_lyrics',
  'font_chords',
  'font_annotations',
]
const reset = () => {
  for (const key of KEYS) localStorage.removeItem(key)
  themeManager.setTheme('light')
  applyAppearance()
}

describe('chart-colours-dialog', () => {
  beforeEach(reset)
  afterEach(reset)

  const root = document.documentElement
  const show = async () => {
    const el = await fixture<ChartColoursDialog>(
      html`<chart-colours-dialog></chart-colours-dialog>`
    )
    await el.show()
    return el
  }
  const $ = <T extends Element>(el: ChartColoursDialog, selector: string) =>
    el.shadowRoot?.querySelector(selector) as T
  const row = (el: ChartColoursDialog, part: string) =>
    $<HTMLElement>(el, `.row[data-part="${part}"]`)
  const pick = async (el: ChartColoursDialog, label: string, value: string) => {
    const input = $<HTMLInputElement>(el, `input[aria-label="${label}"]`)
    input.value = value
    input.dispatchEvent(new Event('input'))
    await el.updateComplete
  }
  const choose = async (el: ChartColoursDialog, label: string, value: string) => {
    const select = $<HTMLSelectElement>(el, `select[aria-label="${label}"]`)
    select.value = value
    select.dispatchEvent(new Event('change'))
    await el.updateComplete
  }
  const press = async (el: ChartColoursDialog, label: string) => {
    $<HTMLButtonElement>(el, `button[aria-label="${label}"]`).click()
    await el.updateComplete
  }

  it('opens on the theme on show, with its colours, and is accessible', async () => {
    const el = await show()
    expect($<HTMLDialogElement>(el, 'app-modal')).to.exist
    expect(el.shadowRoot?.textContent).to.contain('Colours for the light theme')
    const light = ThemeManager.themes.light as Record<string, string>
    expect($<HTMLInputElement>(el, 'input[aria-label="Chords colour"]').value).to.equal(
      light['chord-color']
    )
    expect($<HTMLInputElement>(el, 'input[aria-label="Lyrics colour"]').value).to.equal(
      light['text-color']
    )
    // (nothing to put back: the button is there, and greyed)
    const back = $<HTMLButtonElement>(
      el,
      'button[aria-label="Back to the theme\'s colour for Chords"]'
    )
    expect(back.disabled).to.equal(true)
    expect(el.shadowRoot?.querySelectorAll('.warning')).to.have.length(0)
    await expect(el).to.be.accessible(A11Y)
  })

  it('changes a colour of the theme on show only, at once, and puts it back', async () => {
    const el = await show()
    await pick(el, 'Lyrics colour', '#884400')
    expect(getChartColours('light')).to.deep.equal({ lyrics: '#884400' })
    expect(getChartColours('dark')).to.deep.equal({})
    expect(root.style.getPropertyValue('--lyrics-color')).to.equal('#884400')

    expect(
      $<HTMLButtonElement>(el, 'button[aria-label="Back to the theme\'s colour for Lyrics"]')
        .disabled
    ).to.equal(false)
    await press(el, "Back to the theme's colour for Lyrics")
    expect(getChartColours('light')).to.deep.equal({})
    expect(root.style.getPropertyValue('--lyrics-color')).to.equal('')
  })

  it('chooses a highlight for chords and for annotations each', async () => {
    const el = await show()
    // (None is pressed while there is no highlight)
    const none = (part: string) =>
      $<HTMLButtonElement>(el, `button[aria-label="None for ${part}"]`).getAttribute('aria-pressed')
    const swatch = (part: string) => $<HTMLInputElement>(el, `input[aria-label="${part} colour"]`)
    expect(none('Chord highlight')).to.equal('true')
    // (with no highlight, the swatch shows the default; a tap on it turns that on, in this theme's shade)
    expect(swatch('Chord highlight').value).to.equal('#fff4a3')
    swatch('Chord highlight').click()
    await el.updateComplete
    await pick(el, 'Annotation highlight colour', '#ffe08a')
    expect(getChartColours('light')).to.deep.equal({
      chord_tint: 'yellow',
      annotation_tint: '#ffe08a',
    })
    expect(root.style.getPropertyValue('--chord-tint-bg')).to.equal('#fff4a3')
    expect(root.style.getPropertyValue('--annotation-tint-bg')).to.equal('#ffe08a')
    expect(none('Chord highlight')).to.equal('false')
    // (a tap on a highlight already on changes nothing until a colour is picked)
    swatch('Annotation highlight').click()
    expect(getChartColours('light').annotation_tint).to.equal('#ffe08a')

    await press(el, 'None for Chord highlight')
    expect(getChartColours('light').chord_tint).to.equal(undefined)
    expect(root.style.getPropertyValue('--chord-tint-bg')).to.equal('')

    themeManager.setTheme('dark')
    await el.updateComplete
    expect(swatch('Chord highlight').value).to.equal('#5c5212')
  })

  it('lines the pickers up, with each reset or None in the column after them', async () => {
    const el = await show()
    const lefts = [...(el.shadowRoot?.querySelectorAll<HTMLElement>('.colour') ?? [])].map(picker =>
      Math.round(picker.getBoundingClientRect().left)
    )
    expect(lefts).to.have.length(6)
    expect(new Set(lefts).size).to.equal(1)
    const centre = (box: DOMRect) => Math.round(box.left + box.width / 2)
    const after = [...(el.shadowRoot?.querySelectorAll<HTMLElement>('.reset, .none') ?? [])].map(
      button => centre(button.getBoundingClientRect())
    )
    expect(after).to.have.length(6)
    expect(new Set(after).size).to.equal(1)
  })

  it('names the font each part has unless another is chosen', async () => {
    const el = await show()
    const first = (label: string) =>
      $<HTMLSelectElement>(el, `select[aria-label="${label}"]`).options[0]?.textContent?.trim()
    // (the lyrics follow the app's font, so their default is named after it)
    expect(first('Lyrics font')).to.equal('System UI (default)')
    expect(first('Chords font')).to.equal('Source Sans Pro (default)')
    expect(first('Annotations font')).to.equal('Caveat (default)')

    setFontChoice('ui', 'serif')
    await el.updateComplete
    expect(first('Lyrics font')).to.equal('Serif (default)')
  })

  it('chooses a font for the lyrics, the chords and annotations each, in both themes', async () => {
    const el = await show()
    await choose(el, 'Lyrics font', 'clear')
    await choose(el, 'Chords font', 'mono')
    await choose(el, 'Annotations font', 'serif')
    expect(getFontChoice('lyrics')).to.equal('clear')
    expect(getFontChoice('ui')).to.equal('default')
    expect(root.style.getPropertyValue('--font-family-lyrics')).to.contain('Verdana')
    expect(root.style.getPropertyValue('--font-family-chords')).to.contain('monospace')
    expect(root.style.getPropertyValue('--font-family-annotation')).to.contain('Georgia')
    // (the preview draws in them)
    const words = $<HTMLElement>(el, '.preview .words')
    expect(getComputedStyle(words).fontFamily).to.contain('Verdana')
    themeManager.setTheme('dark')
    await el.updateComplete
    expect($<HTMLSelectElement>(el, 'select[aria-label="Lyrics font"]').value).to.equal('clear')
    await choose(el, 'Annotations font', 'default')
    // (back to the handwriting of the stylesheet)
    expect(root.style.getPropertyValue('--font-family-annotation')).to.equal('')
  })

  it('says when a chosen colour is hard to read, and keeps it', async () => {
    const el = await show()
    await pick(el, 'Chords colour', '#fafafa')
    expect(row(el, 'chords').textContent).to.match(/Hard to read: \d+\.\d:1/)
    expect(getChartColours('light').chords).to.equal('#fafafa')

    // (on a highlight, it is the highlight it must read on)
    await pick(el, 'Chords colour', '#202020')
    expect(row(el, 'chords').querySelector('.warning')).to.equal(null)
    await pick(el, 'Chord highlight colour', '#101010')
    expect(row(el, 'chords').querySelector('.warning')).to.not.equal(null)
    expect(root.style.getPropertyValue('--chord-tint-ink')).to.equal('#202020')
  })

  it('says when the two kinds of annotation look alike', async () => {
    const el = await show()
    expect(row(el, 'annotation_shared').querySelector('.warning')).to.equal(null)
    await pick(el, 'Your own annotations colour', '#b8431f')
    expect(row(el, 'annotation_shared').textContent).to.contain('look like your own annotations')
  })

  it('puts all the theme colours back at once', async () => {
    const el = await show()
    const resetButton = () =>
      [...(el.shadowRoot?.querySelectorAll('button') ?? [])].find(
        button => button.textContent?.trim() === 'Reset all'
      ) as HTMLButtonElement
    expect(resetButton().disabled).to.equal(true)
    await pick(el, 'Chords colour', '#aa0000')
    await pick(el, 'Annotation highlight colour', '#ffe08a')
    await choose(el, 'Annotations font', 'clear')
    expect(resetButton().disabled).to.equal(false)
    resetButton().click()
    await el.updateComplete
    expect(getChartColours('light')).to.deep.equal({})
    expect(getFontChoice('annotations')).to.equal('default')
    expect(root.style.getPropertyValue('--font-family-annotation')).to.equal('')
    expect(root.style.getPropertyValue('--annotation-tint-bg')).to.equal('')
  })

  it('follows the theme, and a change made elsewhere', async () => {
    const el = await show()
    setChartColours('dark', { chords: '#ff00ff' })
    themeManager.setTheme('dark')
    await el.updateComplete
    expect(el.shadowRoot?.textContent).to.contain('Colours for the dark theme')
    expect($<HTMLInputElement>(el, 'input[aria-label="Chords colour"]').value).to.equal('#ff00ff')
  })
})
