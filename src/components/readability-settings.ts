import { css, html, LitElement } from 'lit'
import { createRef, ref } from 'lit/directives/ref.js'
import { styleMap } from 'lit/directives/style-map.js'
import { type ChartColours, type ChartTheme, TEXT_COLOURS } from '../js/settings/chart-colours.ts'
import { tintBackground } from '../js/settings/chord-tint.ts'
import { FONT_CHOICES, fontChoiceLabel, normaliseFont } from '../js/settings/fonts.ts'
import {
  AppearancePreferenceEvent,
  getChartColours,
  getFontChoice,
  setFontChoice,
} from '../js/settings/preferences.ts'
import { ThemeChangeEvent } from '../js/settings/theme-manager.ts'
import { t } from '../js/text.ts'
import type { ChartColoursDialog } from './chart-colours-dialog.ts'
import { shownColour, shownTheme } from './chart-colours-dialog.ts'
import { renderSetting } from './setting-row.ts'
import { buttonStyles, fieldStyles, settingStyles } from './shared-styles.ts'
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
    settingStyles,
    css`
      :host {
        display: block;
      }

      .summary {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.75rem;
      }

      .btn {
        min-height: 2.75rem;
        padding: 0.5rem 1rem;
        font-size: var(--font-ui-small);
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
        <button
          class="btn"
          type="button"
          aria-label=${t('colours-customise')}
          @click=${() => this._dialog.value?.show()}
        >
          ${t('colours-change')}
        </button>
      </div>
    `
  }

  _renderAppFont() {
    return html`
      <select
        class="field"
        id="app-font"
        name="app-font"
        aria-describedby="app-font-text"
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
      <div class="settings">
        ${renderSetting(
          { id: 'app-font', label: t('font-heading'), description: t('font-text') },
          this._renderAppFont()
        )}
        ${renderSetting(
          {
            id: 'chart-colours',
            label: t('colours-heading'),
            description: t(this._theme === 'dark' ? 'colours-text-dark' : 'colours-text-light'),
          },
          this._renderSummary(),
          { wide: true, group: true }
        )}
      </div>
      <chart-colours-dialog ${ref(this._dialog)}></chart-colours-dialog>
    `
  }
}

customElements.define('readability-settings', ReadabilitySettings)

declare global {
  interface HTMLElementTagNameMap {
    'readability-settings': ReadabilitySettings
  }
}
