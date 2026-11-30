import { css, html, LitElement } from 'lit'
import { createRef, ref } from 'lit/directives/ref.js'
import { styleMap } from 'lit/directives/style-map.js'
import { type ChartColours, type ChartTheme, TEXT_COLOURS } from '../js/chart-colours.ts'
import { tintBackground } from '../js/chord-tint.ts'
import { FONT_AREAS, FONT_CHOICES, type FontArea, normaliseFont } from '../js/fonts.ts'
import {
  AppearancePreferenceEvent,
  getChartColours,
  getFontChoice,
  setFontChoice,
} from '../js/preferences.ts'
import { t } from '../js/text.ts'
import { ThemeChangeEvent } from '../js/theme-manager.ts'
import type { ChartColoursDialog } from './chart-colours-dialog.ts'
import { shownColour, shownTheme } from './chart-colours-dialog.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'
import './chart-colours-dialog.ts'

const AREA_LABELS: Record<FontArea, { label: string; description: string }> = {
  ui: {
    get label() {
      return t('font-area-ui')
    },
    get description() {
      return t('font-area-ui-description')
    },
  },
  lyrics: {
    get label() {
      return t('font-area-lyrics')
    },
    get description() {
      return t('font-area-lyrics-description')
    },
  },
  chords: {
    get label() {
      return t('font-area-chords')
    },
    get description() {
      return t('font-area-chords-description')
    },
  },
}

/**
 * Accessibility: chart colours and fonts (Preferences). The colours of the theme on show, in a row,
 * with a button to the dialog that changes them (chart-colours-dialog.ts); and a typeface for the
 * app, the lyrics and the chords each. Changes apply at once, with no reload.
 */
export class ReadabilitySettings extends LitElement {
  static override properties = {
    _theme: { state: true },
    _colours: { state: true },
    _fonts: { state: true },
  }

  declare _theme: ChartTheme
  declare _colours: ChartColours
  declare _fonts: Record<FontArea, string>

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      :host {
        display: block;
      }

      .group {
        margin-bottom: 1rem;
      }

      .group:last-child {
        margin-bottom: 0;
      }

      .label {
        display: block;
        font-size: var(--font-ui-small);
        font-weight: 600;
        margin-bottom: 0.25rem;
      }

      .description {
        font-size: var(--font-ui-small);
        opacity: 0.7;
        margin-bottom: 0.75rem;
        line-height: 1.3;
      }

      .summary {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.75rem;
      }

      .chips {
        display: flex;
        gap: 0.35rem;
        padding: 0.35rem 0.5rem;
        border: 1px solid var(--tint-border);
        border-radius: 1.5rem;
        background: var(--bg-color);
      }

      .chip {
        box-sizing: border-box;
        width: 1.5rem;
        height: 1.5rem;
        border-radius: 50%;
        border: 1px solid var(--tint-border);
        background: var(--chip);
      }

      /* A tint that is off: the page, struck through */
      .chip.none {
        background: linear-gradient(
          135deg,
          transparent calc(50% - 1px),
          var(--text-secondary) calc(50% - 1px),
          var(--text-secondary) calc(50% + 1px),
          transparent calc(50% + 1px)
        );
      }

      /* Each menu under a one-line name, so the menus line up whatever the names say */
      .fonts {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
        gap: 0.75rem 1rem;
      }

      .fonts label {
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
        min-width: 0;
        font-size: var(--font-ui-small);
      }

      .fonts .area {
        font-weight: 600;
      }

      /* Under the menu, so that the menus line up whatever the names say */
      .fonts .hint {
        opacity: 0.7;
      }
    `,
  ]

  _onChange = () => this._read()

  constructor() {
    super()
    this._theme = shownTheme()
    this._colours = getChartColours(this._theme)
    this._fonts = this._readFonts()
  }

  _dialog = createRef<ChartColoursDialog>()

  override connectedCallback() {
    super.connectedCallback()
    window.addEventListener(AppearancePreferenceEvent.type, this._onChange)
    window.addEventListener(ThemeChangeEvent.type, this._onChange)
    this._read()
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener(AppearancePreferenceEvent.type, this._onChange)
    window.removeEventListener(ThemeChangeEvent.type, this._onChange)
  }

  _readFonts(): Record<FontArea, string> {
    return Object.fromEntries(
      FONT_AREAS.map(area => [area, normaliseFont(getFontChoice(area))])
    ) as Record<FontArea, string>
  }

  /** Follow a choice made elsewhere (another tab is not heard; this page's own changes are) */
  _read(): void {
    this._theme = shownTheme()
    this._colours = getChartColours(this._theme)
    this._fonts = this._readFonts()
  }

  _chooseFont(area: FontArea, event: Event): void {
    const id = normaliseFont((event.target as HTMLSelectElement).value)
    this._fonts = { ...this._fonts, [area]: id }
    setFontChoice(area, id)
  }

  /** The theme's colours as they are now: each text colour, then the two tints */
  _renderSummary() {
    const chip = (colour: string | null) =>
      colour
        ? html`<span class="chip" style=${styleMap({ '--chip': colour })}></span>`
        : html`<span class="chip none"></span>`
    const tint = (value: string | undefined) => chip(tintBackground(value ?? '', this._theme))
    return html`
      <div class="summary">
        <span class="chips" role="img" aria-label=${t('colours-summary-label')}>
          ${TEXT_COLOURS.map(field => chip(shownColour(this._theme, this._colours, field)))}
          ${tint(this._colours.chord_tint)} ${tint(this._colours.annotation_tint)}
        </span>
        <button class="btn" type="button" @click=${() => this._dialog.value?.show()}>
          ${t('colours-customise')}
        </button>
      </div>
      <chart-colours-dialog ${ref(this._dialog)}></chart-colours-dialog>
    `
  }

  _renderFontPicker(area: FontArea) {
    const { label, description } = AREA_LABELS[area]
    return html`
      <label>
        <span class="area">${label}</span>
        <select
          class="field"
          aria-label=${t('font-picker-label', { area: label })}
          .value=${this._fonts[area]}
          @change=${(event: Event) => this._chooseFont(area, event)}
        >
          ${FONT_CHOICES.map(
            choice => html`
              <option
                value=${choice.id}
                title=${choice.note}
                ?selected=${this._fonts[area] === choice.id}
              >
                ${choice.label}
              </option>
            `
          )}
        </select>
        <span class="hint">${description}</span>
      </label>
    `
  }

  override render() {
    return html`
      <div class="group">
        <span class="label">${t('colours-heading')}</span>
        <div class="description">
          ${t(this._theme === 'dark' ? 'colours-text-dark' : 'colours-text-light')}
        </div>
        ${this._renderSummary()}
      </div>

      <div class="group">
        <span class="label">${t('font-heading')}</span>
        <div class="description">
          ${t('font-text')}
        </div>
        <div class="fonts">${FONT_AREAS.map(area => this._renderFontPicker(area))}</div>
      </div>
    `
  }
}

customElements.define('readability-settings', ReadabilitySettings)

declare global {
  interface HTMLElementTagNameMap {
    'readability-settings': ReadabilitySettings
  }
}
