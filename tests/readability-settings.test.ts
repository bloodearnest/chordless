import { expect, fixture, html } from '@open-wc/testing'
import type { AppModal } from '../src/components/app-modal.ts'
import type { ReadabilitySettings } from '../src/components/readability-settings.ts'
import { applyAppearance } from '../src/js/appearance.ts'
import { getChartColours, getFontChoice, setChartColours } from '../src/js/preferences.ts'
import { ThemeManager, themeManager } from '../src/js/theme-manager.ts'
import { A11Y, suppressConsoleLogs } from './test-helpers.ts'
import '../src/components/readability-settings.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const KEYS = [
  'chord_tint',
  'chart_colours_light',
  'chart_colours_dark',
  'font_ui',
  'font_lyrics',
  'font_chords',
]
const reset = () => {
  for (const key of KEYS) localStorage.removeItem(key)
  themeManager.setTheme('light')
  applyAppearance()
}

describe('readability-settings', () => {
  beforeEach(reset)
  afterEach(reset)

  const show = () =>
    fixture<ReadabilitySettings>(html`<readability-settings></readability-settings>`)
  const root = document.documentElement
  const select = (el: ReadabilitySettings, label: string) =>
    el.shadowRoot?.querySelector(`select[aria-label="${label}"]`) as HTMLSelectElement
  const chips = (el: ReadabilitySettings) => [
    ...(el.shadowRoot?.querySelectorAll<HTMLElement>('.chips .chip') ?? []),
  ]

  it('shows the theme colours and no highlights, and opens the colours to change them', async () => {
    const el = await show()
    const shown = chips(el)
    expect(shown).to.have.length(6)
    expect(shown[1]?.style.getPropertyValue('--chip')).to.equal(
      (ThemeManager.themes.light as Record<string, string>)['chord-color']
    )
    expect(shown.slice(4).every(chip => chip.classList.contains('none'))).to.equal(true)
    expect(el.shadowRoot?.textContent).to.contain('for the light theme')

    const open = [...(el.shadowRoot?.querySelectorAll('button') ?? [])].find(
      button => button.textContent?.trim() === 'Change colours'
    ) as HTMLButtonElement
    open.click()
    const dialog = el.shadowRoot?.querySelector('chart-colours-dialog')
    await dialog?.updateComplete
    expect(dialog?.shadowRoot?.querySelector<AppModal>('app-modal')?.open).to.equal(true)
    dialog?.shadowRoot?.querySelector<AppModal>('app-modal')?.close()
    await expect(el).to.be.accessible(A11Y)
  })

  it('follows the colours of the theme on show', async () => {
    const el = await show()
    setChartColours('dark', { chords: '#ff00ff', chord_tint: 'yellow' })
    await el.updateComplete
    expect(chips(el)[1]?.style.getPropertyValue('--chip')).to.not.equal('#ff00ff')
    themeManager.setTheme('dark')
    await el.updateComplete
    expect(chips(el)[1]?.style.getPropertyValue('--chip')).to.equal('#ff00ff')
    expect(chips(el)[4]?.style.getPropertyValue('--chip')).to.equal('#5c5212')
    expect(el.shadowRoot?.textContent).to.contain('for the dark theme')
  })

  it('carries over a preset that has gone as its own colour in each theme', async () => {
    localStorage.setItem('chord_tint', 'green')
    applyAppearance()
    expect(root.style.getPropertyValue('--chord-tint-bg')).to.equal('#d8f5d0')
    themeManager.setTheme('dark')
    expect(root.style.getPropertyValue('--chord-tint-bg')).to.equal('#1f5a2a')
  })

  it('carries over the chord highlight of before in both themes', () => {
    localStorage.setItem('chord_tint', '#ffe08a')
    expect(getChartColours('light').chord_tint).to.equal('#ffe08a')
    expect(getChartColours('dark').chord_tint).to.equal('#ffe08a')
  })

  it('chooses a font for the app, lyrics and chords each', async () => {
    const el = await show()
    const lyrics = select(el, 'Lyrics font')
    lyrics.value = 'clear'
    lyrics.dispatchEvent(new Event('change'))
    expect(getFontChoice('lyrics')).to.equal('clear')
    expect(getFontChoice('chords')).to.equal('default')
    expect(getFontChoice('ui')).to.equal('default')
    expect(root.style.getPropertyValue('--font-family-lyrics')).to.contain('Verdana')
    expect(root.style.getPropertyValue('--font-family-chords')).to.equal('')
    expect(root.style.getPropertyValue('--font-family-base')).to.equal('')

    const chords = select(el, 'Chords font')
    chords.value = 'mono'
    chords.dispatchEvent(new Event('change'))
    expect(root.style.getPropertyValue('--font-family-chords')).to.contain('monospace')

    const app = select(el, 'App font')
    app.value = 'serif'
    app.dispatchEvent(new Event('change'))
    expect(root.style.getPropertyValue('--font-family-base')).to.contain('Georgia')

    lyrics.value = 'default'
    lyrics.dispatchEvent(new Event('change'))
    expect(root.style.getPropertyValue('--font-family-lyrics')).to.equal('')
  })

  it('ignores a stored value that is not a choice', async () => {
    localStorage.setItem('chart_colours_light', '{"chord_tint":"teal; color: red","lyrics":"red"}')
    localStorage.setItem('font_chords', 'papyrus')
    applyAppearance()
    const el = await show()
    expect(chips(el)[4]?.classList.contains('none')).to.equal(true)
    expect(select(el, 'Chords font').value).to.equal('default')
    expect(root.style.getPropertyValue('--chord-tint-bg')).to.equal('')
    expect(root.style.getPropertyValue('--lyrics-color')).to.equal('')
    expect(root.style.getPropertyValue('--font-family-chords')).to.equal('')
  })

  it('puts the reader colours of the theme on show on the page, and the theme ones back', () => {
    const light = ThemeManager.themes.light as Record<string, string>
    setChartColours('dark', { chords: '#ff00ff', lyrics: '#00ff00', annotation_tint: 'yellow' })
    expect(root.style.getPropertyValue('--chord-color')).to.equal(light['chord-color'])
    expect(root.style.getPropertyValue('--lyrics-color')).to.equal('')
    expect(root.style.getPropertyValue('--annotation-tint-bg')).to.equal('')

    themeManager.setTheme('dark')
    expect(root.style.getPropertyValue('--chord-color')).to.equal('#ff00ff')
    expect(root.style.getPropertyValue('--lyrics-color')).to.equal('#00ff00')
    expect(root.style.getPropertyValue('--annotation-tint-bg')).to.equal('#5c5212')
    expect(root.style.getPropertyValue('--annotation-tint-ink')).to.not.equal('')
    expect(root.style.getPropertyValue('--annotation-shared-tint-ink')).to.not.equal('')

    setChartColours('dark', { chord_tint: '#ffffff' })
    const dark = ThemeManager.themes.dark as Record<string, string>
    expect(root.style.getPropertyValue('--chord-color')).to.equal(dark['chord-color'])
    expect(root.style.getPropertyValue('--lyrics-color')).to.equal('')
    expect(root.style.getPropertyValue('--annotation-tint-bg')).to.equal('')
    // (the theme's chord colour does not read on white, so an ink that does is used)
    expect(root.style.getPropertyValue('--chord-tint-ink')).to.not.equal(dark['chord-color'])

    setChartColours('dark', { chord_tint: '#ffffff', chords: '#eeeeee' })
    // (a colour the reader chose is kept, however it reads)
    expect(root.style.getPropertyValue('--chord-tint-ink')).to.equal('#eeeeee')
  })
})
