import { css, html, LitElement } from 'lit'
import { createRef, ref } from 'lit/directives/ref.js'
import { styleMap } from 'lit/directives/style-map.js'
import { type ChartColours, type ChartTheme, TEXT_COLOURS } from '../js/chart-colours.ts'
import { tintBackground } from '../js/chord-tint.ts'
import { FONT_CHOICES, fontChoiceLabel, normaliseFont } from '../js/fonts.ts'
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

/**
 * Below the theme and text size (Preferences, Appearance and accessibility): the app's font, and the
 * chart's colours of the theme on show, in a row, with a button to the dialog that changes the
 * chart's colours and fonts (chart-colours-dialog.ts). Changes apply at once, with no reload.
 */
export class ReadabilitySettings extends LitElement {
  static override properties = {
    _theme: { state: true },
    _colours: { state: true },
    _appFont: { state: true },
  }

  declare _theme: ChartTheme
  declare _colours: ChartColours
  declare _appFont: string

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
    `,
  ]

  _onChange = () => this._read()

  constructor() {
    super()
    this._theme = shownTheme()
    this._colours = getChartColours(this._theme)
    this._appFont = normaliseFont(getFontChoice('ui'))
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

  /** Follow a choice made elsewhere (another tab is not heard; this page's own changes are) */
  _read(): void {
    this._theme = shownTheme()
    this._colours = getChartColours(this._theme)
    this._appFont = normaliseFont(getFontChoice('ui'))
  }

  _chooseAppFont(event: Event): void {
    this._appFont = normaliseFont((event.target as HTMLSelectElement).value)
    setFontChoice('ui', this._appFont)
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

  _renderAppFont() {
    return html`
      <select
        class="field"
        aria-label=${t('font-heading')}
        .value=${this._appFont}
        @change=${(event: Event) => this._chooseAppFont(event)}
      >
        ${FONT_CHOICES.map(
          choice => html`
            <option value=${choice.id} title=${choice.note} ?selected=${this._appFont === choice.id}>
              ${fontChoiceLabel(choice, 'ui')}
            </option>
          `
        )}
      </select>
    `
  }

  override render() {
    return html`
      <div class="group">
        <span class="label">${t('font-heading')}</span>
        <div class="description">
          ${t('font-text')}
        </div>
        ${this._renderAppFont()}
      </div>

      <div class="group">
        <span class="label">${t('colours-heading')}</span>
        <div class="description">
          ${t(this._theme === 'dark' ? 'colours-text-dark' : 'colours-text-light')}
        </div>
        ${this._renderSummary()}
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
