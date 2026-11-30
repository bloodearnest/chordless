import { css, html, LitElement, nothing } from 'lit'
import { styleMap } from 'lit/directives/style-map.js'
import { CHART_THEMES, type ChartTheme } from '../js/chart-colours.ts'
import { contrastRatio, TINT_PRESETS, tintColours } from '../js/chord-tint.ts'
import { FONT_AREAS, FONT_CHOICES, type FontArea, normaliseFont } from '../js/fonts.ts'
import {
  AppearancePreferenceEvent,
  getChartColours,
  getFontChoice,
  setChartColours,
  setFontChoice,
} from '../js/preferences.ts'
import { t } from '../js/text.ts'
import { ThemeChangeEvent, ThemeManager } from '../js/theme-manager.ts'
import { fieldStyles } from './shared-styles.ts'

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

/** A verse to show the choices on: the chords and the words they fall on */
const SAMPLE: readonly (readonly [string, string])[][] = [
  [
    ['G', 'A-ma'],
    ['', 'zing '],
    ['C', 'grace, '],
    ['G', 'how '],
    ['Em', 'sweet '],
  ],
  [
    ['G', 'the '],
    ['D', 'sound '],
    ['', 'that '],
    ['C', 'saved a '],
    ['G', 'wretch'],
  ],
]

const THEMES = ['light', 'dark'] as const

/**
 * Accessibility: chord highlight and fonts (Preferences): a tint behind the chords (not the words) to help
 * readers with dyslexia or visual stress, and a typeface for the app, the lyrics and the chords
 * each. A verse is drawn in the light theme and the dark, whichever is on, so a choice can be
 * seen in both before it is made. Changes apply at once, with no reload.
 */
export class ReadabilitySettings extends LitElement {
  static override properties = {
    _tints: { state: true },
    _fonts: { state: true },
  }

  /** The chord highlight in each theme ('' for none) */
  declare _tints: Record<ChartTheme, string>
  declare _fonts: Record<FontArea, string>

  static override styles = [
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

      .swatches {
        display: flex;
        flex-wrap: wrap;
        gap: 0.75rem;
        align-items: flex-start;
      }

      .swatch {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.25rem;
        padding: 0;
        border: none;
        background: none;
        color: inherit;
        font: inherit;
        font-size: var(--font-ui-small);
        cursor: pointer;
      }

      .swatch .chip {
        box-sizing: border-box;
        width: 2.75rem;
        height: 2.75rem;
        border-radius: 50%;
        border: 2px solid var(--tint-border);
        /* the light theme's colour above the diagonal, the dark theme's below */
        background: linear-gradient(135deg, var(--light) 50%, var(--dark) 50%);
      }

      .swatch.none .chip {
        background: var(--bg-color);
        position: relative;
      }

      .swatch.none .chip::after {
        content: '';
        position: absolute;
        inset: 0;
        border-radius: 50%;
        background: linear-gradient(
          135deg,
          transparent calc(50% - 1px),
          var(--text-secondary) calc(50% - 1px),
          var(--text-secondary) calc(50% + 1px),
          transparent calc(50% + 1px)
        );
      }

      .swatch[aria-pressed='true'] .chip {
        border-color: var(--color-primary);
        box-shadow: 0 0 0 2px var(--color-primary);
      }

      .swatch:focus-visible .chip {
        outline: 2px solid var(--focus-ring);
        outline-offset: 3px;
      }

      .custom input[type='color'] {
        width: 2.75rem;
        height: 2.75rem;
        padding: 0;
        border: 2px solid var(--tint-border);
        border-radius: 50%;
        background: none;
        cursor: pointer;
      }

      .custom.on input[type='color'] {
        border-color: var(--color-primary);
        box-shadow: 0 0 0 2px var(--color-primary);
      }

      .previews {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
        gap: 0.75rem;
        margin-top: 1rem;
      }

      .preview {
        border: 1px solid var(--tint-border);
        border-radius: 6px;
        padding: 0.75rem 1rem;
        /* Drawn in a theme of its own: the colours come from that theme, set inline */
        background: var(--pv-bg);
        color: var(--pv-text);
      }

      .preview .name {
        font-size: var(--font-ui-small);
        font-family: var(--font-family-base);
        opacity: 0.7;
        margin-bottom: 0.5rem;
      }

      .verse {
        /* The sample is for comparing looks, not the lyrics' size: it should fit a phone */
        font-size: var(--font-ui);
        font-family: var(--font-family-lyrics);
        line-height: 1.4;
      }

      .verse .line {
        display: flex;
        flex-wrap: wrap;
        margin-bottom: 0.4em;
      }

      .verse .seg {
        display: inline-flex;
        flex-direction: column;
        white-space: pre;
      }

      .verse .chord {
        font-family: var(--font-family-chords);
        font-size: 0.9em;
        font-weight: bold;
        line-height: 1.1em;
        min-height: 1.1em;
        color: var(--pv-chord);
      }

      .verse .chord span {
        background: var(--pv-tint, transparent);
        color: var(--pv-ink, var(--pv-chord));
        border-radius: 0.2em;
        box-shadow: 0 0 0 0.15em var(--pv-tint, transparent);
      }

      .ratio {
        margin-top: 0.5rem;
        font-size: var(--font-ui-small);
        opacity: 0.7;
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
    this._tints = this._readTints()
    this._fonts = this._readFonts()
  }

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

  _readTints(): Record<ChartTheme, string> {
    return Object.fromEntries(
      CHART_THEMES.map(theme => [theme, getChartColours(theme).chord_tint ?? ''])
    ) as Record<ChartTheme, string>
  }

  /** The highlight of the theme on show, which the swatches say */
  get _tint(): string {
    return this._tints[document.documentElement.style.colorScheme === 'dark' ? 'dark' : 'light']
  }

  /** Follow a choice made elsewhere (another tab is not heard; this page's own changes are) */
  _read(): void {
    this._tints = this._readTints()
    this._fonts = this._readFonts()
  }

  /** (one highlight for both themes, until the chart colours have a page of their own) */
  _chooseTint(tint: string): void {
    this._tints = { light: tint, dark: tint }
    for (const theme of CHART_THEMES) {
      const colours = { ...getChartColours(theme) }
      if (tint) colours.chord_tint = tint
      else delete colours.chord_tint
      setChartColours(theme, colours)
    }
  }

  _chooseFont(area: FontArea, event: Event): void {
    const id = normaliseFont((event.target as HTMLSelectElement).value)
    this._fonts = { ...this._fonts, [area]: id }
    setFontChoice(area, id)
  }

  _renderSwatches() {
    const custom = this._tint.startsWith('#')
    return html`
      <div class="swatches" role="group" aria-label=${t('tint-group-label')}>
        <button
          class="swatch none"
          type="button"
          aria-pressed=${this._tint === ''}
          aria-label=${t('tint-none-label')}
          @click=${() => this._chooseTint('')}
        >
          <span class="chip"></span>${t('tint-none')}
        </button>
        ${TINT_PRESETS.map(
          preset => html`
            <button
              class="swatch"
              type="button"
              aria-pressed=${this._tint === preset.id}
              aria-label=${t('tint-preset-label', { colour: preset.label })}
              @click=${() => this._chooseTint(preset.id)}
            >
              <span
                class="chip"
                style=${styleMap({ '--light': preset.light, '--dark': preset.dark })}
              ></span
              >${preset.label}
            </button>
          `
        )}
        <label class="swatch custom ${custom ? 'on' : ''}">
          <input
            type="color"
            aria-label=${t('tint-own-label')}
            .value=${custom ? this._tint : '#ffe08a'}
            @input=${(event: Event) => this._chooseTint((event.target as HTMLInputElement).value)}
          />
          ${t('tint-own')}
        </label>
      </div>
    `
  }

  _renderPreview(theme: (typeof THEMES)[number]) {
    const colours = ThemeManager.themes[theme] as Record<string, string>
    const chord = colours['chord-color'] as string
    const tinted = tintColours(this._tints[theme], theme, chord)
    const ratio = tinted ? contrastRatio(tinted.ink, tinted.background) : null
    return html`
      <div
        class="preview"
        data-theme=${theme}
        style=${styleMap({
          '--pv-bg': colours['bg-color'],
          '--pv-text': colours['text-color'],
          '--pv-chord': chord,
          '--pv-tint': tinted?.background ?? null,
          '--pv-ink': tinted?.ink ?? null,
        })}
      >
        <div class="name">${theme === 'light' ? 'Light theme' : 'Dark theme'}</div>
        <div class="verse" aria-hidden="true">
          ${SAMPLE.map(
            line => html`
              <div class="line">
                ${line.map(
                  ([chordName, words]) => html`
                    <span class="seg">
                      <span class="chord"
                        >${chordName ? html`<span>${chordName}</span>` : html`&nbsp;`}</span
                      >
                      <span>${words}</span>
                    </span>
                  `
                )}
              </div>
            `
          )}
        </div>
        ${
          ratio
            ? html`<div class="ratio">${t('tint-contrast', { ratio: ratio.toFixed(1) })}</div>`
            : nothing
        }
      </div>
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
        <span class="label">${t('tint-heading')}</span>
        <div class="description">
          ${t('tint-text')}
        </div>
        ${this._renderSwatches()}
        <div class="previews">${THEMES.map(theme => this._renderPreview(theme))}</div>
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
