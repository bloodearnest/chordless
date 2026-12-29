import { css, html, LitElement, nothing } from 'lit'
import { createRef, ref } from 'lit/directives/ref.js'
import {
  type ChartColours,
  type ChartTheme,
  readsOn,
  TEXT_VARIABLES,
  type TextColour,
  type Tint,
  tooAlike,
} from '../js/settings/chart-colours.ts'
import {
  contrastRatio,
  DEFAULT_TINT,
  tintBackground,
  tintColours,
} from '../js/settings/chord-tint.ts'
import {
  FONT_CHOICES,
  type FontArea,
  fontChoiceLabel,
  normaliseFont,
} from '../js/settings/fonts.ts'
import {
  AppearancePreferenceEvent,
  getChartColours,
  getFontChoice,
  setChartColours,
  setFontChoice,
} from '../js/settings/preferences.ts'
import { ThemeChangeEvent, ThemeManager } from '../js/settings/theme-manager.ts'
import { t } from '../js/text.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { annotationStyles, renderAnnotations } from './chart-annotation.ts'
import './icon.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'

/** The theme on show: the theme manager sets color-scheme to it */
export const shownTheme = (): ChartTheme =>
  document.documentElement.style.colorScheme === 'dark' ? 'dark' : 'light'

/** A theme's own colour for a part of the chart (the lyrics are the theme's text colour) */
export function themeColour(theme: ChartTheme, field: TextColour): string {
  const values = ThemeManager.themes[theme] as Record<string, string>
  return values[field === 'lyrics' ? 'text-color' : TEXT_VARIABLES[field]] as string
}

/** The colour a part of the chart is drawn in, in a theme: the reader's, else the theme's */
export const shownColour = (theme: ChartTheme, colours: ChartColours, field: TextColour): string =>
  colours[field] ?? themeColour(theme, field)

/** Two lines of a verse to show the choices on: the chords and the words they fall on */
const SAMPLE: readonly (readonly (readonly [string, string])[])[] = [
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

/** The fonts the chart has (the app's own is chosen with the theme) */
type ChartFont = Exclude<FontArea, 'ui'>
const CHART_FONTS: readonly ChartFont[] = ['lyrics', 'chords', 'annotations']

const LABELS: Record<TextColour | Tint, () => string> = {
  lyrics: () => t('colours-lyrics'),
  chords: () => t('colours-chords'),
  chord_tint: () => t('colours-chord-tint'),
  annotation_private: () => t('colours-annotation-private'),
  annotation_shared: () => t('colours-annotation-shared'),
  annotation_tint: () => t('colours-annotation-tint'),
}

/** What is behind a part of the chart: its tint, or the page */
function behind(theme: ChartTheme, colours: ChartColours, field: TextColour): string {
  const page = (ThemeManager.themes[theme] as Record<string, string>)['bg-color'] as string
  const tint =
    field === 'chords'
      ? colours.chord_tint
      : field === 'lyrics'
        ? undefined
        : colours.annotation_tint
  return tintColours(tint ?? '', theme, page)?.background ?? page
}

/**
 * The reader's chart colours and fonts (Preferences, Appearance and accessibility). A part each, the
 * lyrics, the chords and annotations, with its colour (each kind of annotation its own), its font,
 * and for chords and annotations a highlight behind them. The colours are for the theme on show only
 * (each theme has its own); the fonts are the same in both. A section of a chart at the top is drawn
 * with the page's own variables, so it shows what the charts will. Each change is applied at once,
 * with no reload; a colour that is hard to read is said so, and kept.
 */
export class ChartColoursDialog extends LitElement {
  static override properties = {
    _theme: { state: true },
    _colours: { state: true },
    _fonts: { state: true },
    _appFont: { state: true },
  }

  declare _theme: ChartTheme
  declare _colours: ChartColours
  declare _fonts: Record<ChartFont, string>
  /** The app's font, which the lyrics follow unless they have their own */
  declare _appFont: string

  _modal = createRef<AppModal>()

  static override styles = [
    buttonStyles,
    fieldStyles,
    annotationStyles,
    css`
      :host {
        display: contents;
      }

      .editing {
        font-size: var(--font-ui-small);
        opacity: 0.8;
        margin: 0 0 0.75rem;
      }

      /* A section of a chart, drawn with the page's own variables */
      .preview {
        border: 1px solid var(--tint-border);
        border-radius: 6px;
        padding: 0.5rem 1rem 0.75rem;
        margin-bottom: 1rem;
        background: var(--bg-color);
        font-size: var(--font-ui);
        line-height: 1.4;
      }

      .preview .title {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 0.1rem 0.6rem;
        margin-bottom: 0.25rem;
      }

      .preview .title strong {
        color: var(--text-secondary);
        font-style: italic;
      }

      .preview .line {
        display: flex;
        flex-wrap: wrap;
        margin-bottom: 0.3em;
      }

      /* One line still shows the chords and lyrics on a short screen. */
      @media (max-height: 48rem) {
        .preview {
          margin-bottom: 0.5rem;
          padding-inline: 0.5rem;
        }

        .preview .line + .line {
          display: none;
        }
      }

      .preview .seg {
        display: inline-flex;
        flex-direction: column;
        white-space: pre;
      }

      .preview .chord {
        font-family: var(--font-family-chords);
        font-size: 0.9em;
        font-weight: bold;
        line-height: 1.1em;
        min-height: 1.1em;
        color: var(--chord-tint-ink, var(--chord-color));
      }

      .preview .chord span {
        background: var(--chord-tint-bg, transparent);
        border-radius: 0.2em;
        box-shadow: 0 0 0 0.15em var(--chord-tint-bg, transparent);
      }

      .preview .words {
        color: var(--lyrics-color, var(--text-color));
        font-family: var(--font-family-lyrics);
      }

      .preview .annotation {
        font-size: var(--font-ui);
      }

      app-modal::part(header) {
        padding-inline: clamp(0.75rem, 4vw, 2rem);
      }

      app-modal::part(body),
      app-modal::part(actions) {
        padding: clamp(0.75rem, 4vw, 2rem);
      }

      details {
        border-top: 1px solid var(--tint-border);
      }

      summary {
        cursor: pointer;
        padding: 0.625rem 0;
        font-size: var(--font-ui);
        font-weight: 600;
      }

      /* A name and its controls side by side, or one under the other where they do not fit (a flex row that
         wraps, not two columns: they made a row wider than a 320px phone) */
      .row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.25rem 0.75rem;
        margin-bottom: 0.5rem;
      }

      .row:last-child {
        margin-bottom: 0;
      }

      .row .name {
        flex: 1 1 6rem;
        min-width: 0;
        font-size: var(--font-ui-small);
      }

      /* A picker and its reset in two columns of the same widths on every row, so the pickers line
         up; a font menu spans both */
      .row .controls {
        display: grid;
        grid-template-columns: auto 3.75rem;
        align-items: center;
        gap: 0.5rem;
        justify-self: end;
        max-width: 100%;
      }

      .row .controls.wide {
        grid-template-columns: auto;
      }

      .row select {
        min-width: min(10rem, 100%);
        max-width: 100%;
      }

      .row .warning {
        flex: 1 1 100%;
        display: flex;
        gap: 0.4rem;
        align-items: flex-start;
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }

      .row .warning app-icon {
        flex: none;
        color: var(--color-warning);
      }

      /* A colour: a button with the colour in it and a pencil, which opens the device's picker */
      .colour {
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        min-height: 2.75rem;
        padding: 0.3rem 0.6rem 0.3rem 0.3rem;
        border: 1px solid var(--border-color);
        border-radius: 8px;
        background: var(--bg-secondary);
        color: var(--text-color);
        cursor: pointer;
      }

      .colour:hover {
        border-color: var(--color-primary);
      }

      .colour:focus-within {
        outline: 2px solid var(--focus-ring);
        outline-offset: 2px;
      }

      .colour.on {
        border-color: var(--color-primary);
        box-shadow: 0 0 0 1px var(--color-primary);
      }

      .colour input {
        -webkit-appearance: none;
        appearance: none;
        width: 2rem;
        height: 2rem;
        padding: 0;
        border: 1px solid var(--tint-border);
        border-radius: 5px;
        background: none;
        cursor: pointer;
      }

      .colour input:focus {
        outline: none;
      }

      .colour input::-webkit-color-swatch-wrapper {
        padding: 0;
      }

      .colour input::-webkit-color-swatch {
        border: none;
        border-radius: 4px;
      }

      .colour input::-moz-color-swatch {
        border: none;
        border-radius: 4px;
      }

      /* Back to the theme's: always there, greyed while there is nothing to put back */
      .reset {
        justify-self: center;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 2.75rem;
        height: 2.75rem;
        padding: 0;
        border: none;
        border-radius: 50%;
        background: none;
        color: var(--text-secondary);
        cursor: pointer;
      }

      .reset:hover:not(:disabled) {
        background: var(--tint);
        color: var(--text-color);
      }

      .reset:focus-visible {
        outline: 2px solid var(--focus-ring);
      }

      .reset:disabled {
        opacity: 0.35;
        cursor: default;
        background: none;
      }

      /* No highlight: in the reset's column, as wide as it is */
      .none {
        box-sizing: border-box;
        width: 100%;
        min-height: 2.75rem;
        padding: 0;
        border: 1px solid var(--border-color);
        border-radius: 8px;
        background: var(--bg-secondary);
        color: var(--text-color);
        font: inherit;
        font-size: var(--font-ui-small);
        cursor: pointer;
      }

      .none[aria-pressed='true'] {
        border-color: var(--color-primary);
        box-shadow: 0 0 0 1px var(--color-primary);
      }

      .none:focus-visible {
        outline: 2px solid var(--focus-ring);
        outline-offset: 2px;
      }

      .actions {
        display: flex;
        gap: 0.5rem;
        justify-content: space-between;
        flex-wrap: wrap;
        width: 100%;
      }
    `,
  ]

  _onChange = () => this._read()

  constructor() {
    super()
    this._theme = shownTheme()
    this._colours = getChartColours(this._theme)
    this._fonts = this._readFonts()
    this._appFont = normaliseFont(getFontChoice('ui'))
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

  _readFonts(): Record<ChartFont, string> {
    return Object.fromEntries(
      CHART_FONTS.map(area => [area, normaliseFont(getFontChoice(area))])
    ) as Record<ChartFont, string>
  }

  /** Follow the theme on show, and a choice made elsewhere */
  _read(): void {
    this._theme = shownTheme()
    this._colours = getChartColours(this._theme)
    this._fonts = this._readFonts()
    this._appFont = normaliseFont(getFontChoice('ui'))
  }

  async show(): Promise<void> {
    this._read()
    await this.updateComplete
    this._modal.value?.show()
  }

  _set(field: TextColour | Tint, value: string | undefined): void {
    const colours = { ...this._colours }
    if (value) colours[field] = value
    else delete colours[field]
    this._colours = colours
    setChartColours(this._theme, colours)
  }

  _setFont(area: ChartFont, id: string): void {
    this._fonts = { ...this._fonts, [area]: id }
    setFontChoice(area, id)
  }

  /** Is anything not the theme's and the app's own? */
  get _changed(): boolean {
    return (
      Object.keys(this._colours).length > 0 ||
      CHART_FONTS.some(area => this._fonts[area] !== 'default')
    )
  }

  _reset(): void {
    this._colours = {}
    setChartColours(this._theme, {})
    for (const area of CHART_FONTS) {
      if (this._fonts[area] !== 'default') this._setFont(area, 'default')
    }
  }

  _renderPreview() {
    return html`
      <div class="preview" aria-hidden="true">
        <div class="title">
          <strong>${t('colours-sample-section')}</strong>
          ${renderAnnotations([
            { id: 'sample-private', text: t('colours-sample-private'), shared: false },
          ])}
        </div>
        ${SAMPLE.map(
          line => html`
            <div class="line">
              ${line.map(
                ([chord, words]) => html`
                  <span class="seg">
                    <span class="chord">${chord ? html`<span>${chord}</span>` : html`&nbsp;`}</span>
                    <span class="words">${words}</span>
                  </span>
                `
              )}
            </div>
          `
        )}
        ${renderAnnotations([
          { id: 'sample-shared', text: t('colours-sample-shared'), shared: true },
        ])}
      </div>
    `
  }

  _renderWarning(text: string) {
    return html`<div class="warning" role="status">
      <app-icon name="warning" size="16"></app-icon><span>${text}</span>
    </div>`
  }

  /** A colour: the swatch opens the device's picker */
  _renderPicker(
    field: TextColour | Tint,
    value: string,
    chosen: boolean,
    label: string,
    onOpen?: () => void
  ) {
    return html`
      <label class="colour ${chosen ? 'on' : ''}">
        <input
          type="color"
          aria-label=${label}
          .value=${value}
          @click=${() => onOpen?.()}
          @input=${(event: Event) => this._set(field, (event.target as HTMLInputElement).value)}
        />
        <app-icon name="edit" size="18"></app-icon>
      </label>
    `
  }

  /** The button that puts the theme's colour back (always there; greyed while it is the theme's) */
  _renderReset(field: TextColour, chosen: boolean, label: string) {
    return html`
      <button
        class="reset"
        type="button"
        ?disabled=${!chosen}
        aria-label=${label}
        title=${label}
        @click=${() => this._set(field, undefined)}
      >
        <app-icon name="refresh" size="20"></app-icon>
      </button>
    `
  }

  _renderColour(field: TextColour, name: string) {
    const part = LABELS[field]()
    const chosen = this._colours[field]
    const colour = shownColour(this._theme, this._colours, field)
    const background = behind(this._theme, this._colours, field)
    // (the theme's own colour is given an ink that reads on a tint, so only a chosen one can fail)
    const hard = chosen && !readsOn(chosen, background)
    const alike =
      field === 'annotation_shared' &&
      tooAlike(colour, shownColour(this._theme, this._colours, 'annotation_private'))
    return html`
      <div class="row" data-part=${field}>
        <span class="name">${name}</span>
        <span class="controls">
          ${this._renderPicker(field, colour, !!chosen, t('colours-pick-label', { part }))}
          ${this._renderReset(field, !!chosen, t('colours-reset-label', { part }))}
        </span>
        ${
          hard
            ? this._renderWarning(
                t('colours-hard-to-read', {
                  ratio: contrastRatio(chosen, background).toFixed(1),
                })
              )
            : nothing
        }
        ${alike ? this._renderWarning(t('colours-alike')) : nothing}
      </div>
    `
  }

  _renderTint(field: Tint) {
    const part = LABELS[field]()
    const tint = this._colours[field] ?? ''
    return html`
      <div class="row" data-part=${field}>
        <span class="name">${t('colours-highlight')}</span>
        <span class="controls" role="group" aria-label=${part}>
          ${this._renderPicker(
            field,
            tintBackground(tint || DEFAULT_TINT, this._theme) as string,
            tint !== '',
            t('colours-pick-label', { part }),
            // (the swatch shows the default highlight while there is none: a tap on it turns that on)
            () => {
              if (!tint) this._set(field, DEFAULT_TINT)
            }
          )}
          <button
            class="none"
            type="button"
            aria-pressed=${tint === ''}
            aria-label=${t('tint-none-label', { part })}
            @click=${() => this._set(field, undefined)}
          >
            ${t('tint-none')}
          </button>
        </span>
      </div>
    `
  }

  _renderFont(area: ChartFont, part: string) {
    return html`
      <div class="row" data-part="font-${area}">
        <span class="name">${t('colours-font')}</span>
        <span class="controls wide">
          <select
            class="field"
            aria-label=${t('font-picker-label', { area: part })}
            .value=${this._fonts[area]}
            @change=${(event: Event) =>
              this._setFont(area, normaliseFont((event.target as HTMLSelectElement).value))}
          >
            ${FONT_CHOICES.map(
              choice => html`
                <option
                  value=${choice.id}
                  title=${choice.note}
                  ?selected=${this._fonts[area] === choice.id}
                >
                  ${fontChoiceLabel(choice, area, this._appFont)}
                </option>
              `
            )}
          </select>
        </span>
      </div>
    `
  }

  override render() {
    const expanded = matchMedia('(min-width: 40rem) and (min-height: 50rem)').matches
    const lyrics = t('colours-lyrics')
    const chords = t('colours-chords')
    const annotations = t('colours-annotations')
    return html`
      <app-modal ${ref(this._modal)} size="medium" heading=${t('colours-dialog-heading')}>
        <p class="editing">
          ${t(this._theme === 'dark' ? 'colours-editing-dark' : 'colours-editing-light')}
        </p>
        ${this._renderPreview()}
        <details ?open=${expanded}>
          <summary>${lyrics}</summary>
          ${this._renderColour('lyrics', t('colours-colour'))} ${this._renderFont('lyrics', lyrics)}
        </details>
        <details ?open=${expanded}>
          <summary>${chords}</summary>
          ${this._renderColour('chords', t('colours-colour'))} ${this._renderTint('chord_tint')}
          ${this._renderFont('chords', chords)}
        </details>
        <details ?open=${expanded}>
          <summary>${annotations}</summary>
          ${this._renderColour('annotation_private', t('colours-annotation-private'))}
          ${this._renderColour('annotation_shared', t('colours-annotation-shared'))}
          ${this._renderTint('annotation_tint')} ${this._renderFont('annotations', annotations)}
        </details>
        <div class="actions" slot="actions">
          <button
            class="btn"
            type="button"
            ?disabled=${!this._changed}
            @click=${() => this._reset()}
          >
            ${t('colours-reset')}
          </button>
          <button class="btn primary" type="button" @click=${() => this._modal.value?.close()}>
            ${t('colours-done')}
          </button>
        </div>
      </app-modal>
    `
  }
}
customElements.define('chart-colours-dialog', ChartColoursDialog)

declare global {
  interface HTMLElementTagNameMap {
    'chart-colours-dialog': ChartColoursDialog
  }
}
