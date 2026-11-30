import { css, html, LitElement, nothing } from 'lit'
import { createRef, ref } from 'lit/directives/ref.js'
import { styleMap } from 'lit/directives/style-map.js'
import {
  type ChartColours,
  type ChartTheme,
  readsOn,
  TEXT_VARIABLES,
  type TextColour,
  type Tint,
  tooAlike,
} from '../js/chart-colours.ts'
import { contrastRatio, TINT_PRESETS, tintColours } from '../js/chord-tint.ts'
import { AppearancePreferenceEvent, getChartColours, setChartColours } from '../js/preferences.ts'
import { t } from '../js/text.ts'
import { ThemeChangeEvent, ThemeManager } from '../js/theme-manager.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { annotationStyles, renderAnnotations } from './chart-annotation.ts'
import './icon.ts'
import { buttonStyles } from './shared-styles.ts'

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

/** A verse to show the colours on: the chords and the words they fall on */
const SAMPLE: readonly (readonly [string, string])[] = [
  ['G', 'A-ma'],
  ['', 'zing '],
  ['C', 'grace, '],
  ['G', 'how '],
  ['Em', 'sweet '],
]

const PART_LABELS: Record<TextColour | Tint, () => string> = {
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
 * The reader's chart colours (Preferences, Accessibility): the lyrics, the chords, both kinds of
 * annotation, and a highlight behind chords and behind annotations, for the theme on show only (each
 * theme has its own). A sample verse at the top is drawn with the page's own variables, so it shows
 * what the charts will. Each change is applied at once, with no reload; a colour that is hard to read
 * is said so, and kept.
 */
export class ChartColoursDialog extends LitElement {
  static override properties = {
    _theme: { state: true },
    _colours: { state: true },
  }

  declare _theme: ChartTheme
  declare _colours: ChartColours

  _modal = createRef<AppModal>()

  static override styles = [
    buttonStyles,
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

      .preview {
        border: 1px solid var(--tint-border);
        border-radius: 6px;
        padding: 0.75rem 1rem;
        margin-bottom: 1rem;
        background: var(--bg-color);
        color: var(--lyrics-color, var(--text-color));
        font-family: var(--font-family-lyrics);
        font-size: var(--font-ui);
        line-height: 1.4;
      }

      .preview .line {
        display: flex;
        flex-wrap: wrap;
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

      .preview .notes {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem 1rem;
        margin-top: 0.5rem;
      }

      .preview .annotation {
        font-size: var(--font-ui);
      }

      .rows {
        display: grid;
        gap: 0.75rem;
      }

      .row {
        display: grid;
        grid-template-columns: 1fr auto;
        align-items: center;
        gap: 0.25rem 0.75rem;
      }

      .row .name {
        font-weight: 600;
        font-size: var(--font-ui-small);
      }

      .row .controls {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-wrap: wrap;
        justify-content: flex-end;
      }

      .row .warning {
        grid-column: 1 / -1;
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

      /* (quieter than the colour beside it, and plain while there is nothing to put back) */
      .btn.default {
        font-size: var(--font-ui-small);
        font-weight: normal;
        min-height: 2.75rem;
      }

      .btn.default:disabled {
        background: none;
        border-color: transparent;
      }

      input[type='color'] {
        width: 2.75rem;
        height: 2.75rem;
        padding: 0;
        border: 2px solid var(--tint-border);
        border-radius: 50%;
        background: none;
        cursor: pointer;
      }

      input[type='color'].chosen,
      .tint-choice[aria-pressed='true'] {
        border-color: var(--color-primary);
        box-shadow: 0 0 0 2px var(--color-primary);
      }

      .tint-choice {
        box-sizing: border-box;
        min-height: 2.75rem;
        padding: 0 0.75rem;
        border: 2px solid var(--tint-border);
        border-radius: 1.5rem;
        background: var(--chip, var(--bg-color));
        color: var(--chip-ink, var(--text-color));
        font: inherit;
        font-size: var(--font-ui-small);
        cursor: pointer;
      }

      .tint-choice:focus-visible,
      input[type='color']:focus-visible {
        outline: 2px solid var(--focus-ring);
        outline-offset: 3px;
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

  /** Follow the theme on show, and a choice made elsewhere */
  _read(): void {
    this._theme = shownTheme()
    this._colours = getChartColours(this._theme)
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

  _reset(): void {
    this._colours = {}
    setChartColours(this._theme, {})
  }

  _renderPreview() {
    return html`
      <div class="preview" aria-hidden="true">
        <div class="line">
          ${SAMPLE.map(
            ([chord, words]) => html`
              <span class="seg">
                <span class="chord">${chord ? html`<span>${chord}</span>` : html`&nbsp;`}</span>
                <span>${words}</span>
              </span>
            `
          )}
        </div>
        <div class="notes">
          ${renderAnnotations([
            { id: 'sample-private', text: t('colours-sample-private'), shared: false },
            { id: 'sample-shared', text: t('colours-sample-shared'), shared: true },
          ])}
        </div>
      </div>
    `
  }

  _renderWarning(text: string) {
    return html`<div class="warning" role="status">
      <app-icon name="warning" size="16"></app-icon><span>${text}</span>
    </div>`
  }

  _renderText(field: TextColour) {
    const part = PART_LABELS[field]()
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
        <span class="name">${part}</span>
        <span class="controls">
          <button
            class="btn default"
            type="button"
            ?disabled=${!chosen}
            aria-label=${t('colours-default-label', { part })}
            @click=${() => this._set(field, undefined)}
          >
            ${t('colours-default')}
          </button>
          <input
            type="color"
            class=${chosen ? 'chosen' : ''}
            aria-label=${t('colours-pick-label', { part })}
            .value=${colour}
            @input=${(event: Event) => this._set(field, (event.target as HTMLInputElement).value)}
          />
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
    const part = PART_LABELS[field]()
    const tint = this._colours[field] ?? ''
    const custom = tint.startsWith('#')
    return html`
      <div class="row" data-part=${field}>
        <span class="name">${part}</span>
        <span class="controls" role="group" aria-label=${part}>
          <button
            class="tint-choice"
            type="button"
            aria-pressed=${tint === ''}
            aria-label=${t('tint-none-label', { part })}
            @click=${() => this._set(field, undefined)}
          >
            ${t('tint-none')}
          </button>
          ${TINT_PRESETS.map(
            preset => html`
              <button
                class="tint-choice"
                type="button"
                aria-pressed=${tint === preset.id}
                aria-label=${t('tint-preset-label', { colour: preset.label, part })}
                style=${styleMap({
                  '--chip': preset[this._theme],
                  '--chip-ink': themeColour(this._theme, 'lyrics'),
                })}
                @click=${() => this._set(field, preset.id)}
              >
                ${preset.label}
              </button>
            `
          )}
          <input
            type="color"
            class=${custom ? 'chosen' : ''}
            aria-label=${t('tint-own-label', { part })}
            .value=${custom ? tint : (TINT_PRESETS[0]?.[this._theme] ?? '#ffe08a')}
            @input=${(event: Event) => this._set(field, (event.target as HTMLInputElement).value)}
          />
        </span>
      </div>
    `
  }

  override render() {
    return html`
      <app-modal ${ref(this._modal)} size="medium" heading=${t('colours-dialog-heading')}>
        <p class="editing">
          ${t(this._theme === 'dark' ? 'colours-editing-dark' : 'colours-editing-light')}
        </p>
        ${this._renderPreview()}
        <div class="rows">
          ${this._renderText('lyrics')} ${this._renderText('chords')}
          ${this._renderTint('chord_tint')} ${this._renderText('annotation_private')}
          ${this._renderText('annotation_shared')} ${this._renderTint('annotation_tint')}
        </div>
        <div class="actions" slot="actions">
          <button
            class="btn"
            type="button"
            ?disabled=${Object.keys(this._colours).length === 0}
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
