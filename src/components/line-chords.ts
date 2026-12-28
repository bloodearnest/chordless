import { css, html, LitElement, nothing, type PropertyValues } from 'lit'
import { classMap } from 'lit/directives/class-map.js'
import type { LineChords, LinePiece, TypedChord } from '../js/line-chords.ts'
import { type ChordAt, chordId } from '../js/sheet-chords.ts'
import { t } from '../js/text.ts'
import { DEFAULT_NASHVILLE_MINOR } from '../js/transpose.ts'
import { readTyped } from '../js/typed-chord.ts'
import { nameList } from '../js/utils/name-list.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'

/**
 * The chords of a line over its words, to change (docs/CHART_EDITOR.md, "One editor for a line"): one is chosen with a tap, and typed in the box
 * below, as the person sees the chords. Several can be changed before `take` is asked for them.
 *
 *   <line-chords .line=${line} .sungIn=${at => ['Verse 1', 'Verse 2']}></line-chords>
 *
 * @element line-chords
 */
export class LineChordsEditor extends LitElement {
  static override properties = {
    line: { attribute: false },
    sungIn: { attribute: false },
    _chosen: { state: true },
    _typed: { state: true },
    _wrong: { state: true },
  }

  declare line: LineChords
  /** The sections a chord is sung in, where that is more than once: it is printed once, and changes in them all */
  declare sungIn: (at: ChordAt) => string[]
  /** The chord in the box (`chordId`) */
  declare _chosen: string
  /** What is typed for the chords that were touched: nothing is no chord */
  declare _typed: ReadonlyMap<string, string>
  /** What is typed for the chosen one is no chord */
  declare _wrong: boolean

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      :host {
        display: block;
      }

      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 0.35rem 0;
        margin-bottom: 0.6rem;
        font-size: var(--font-ui);
      }

      .unit {
        display: inline-flex;
        max-width: 100%;
      }

      .piece {
        display: inline-flex;
        flex-direction: column;
        justify-content: flex-end;
        min-width: 0;
      }

      .lyrics {
        white-space: pre;
      }

      .chord {
        align-self: flex-start;
        margin-right: 0.35rem;
        padding: 0 0.5rem;
        min-width: 2.25rem;
        min-height: 2.25rem;
        box-sizing: border-box;
        font: inherit;
        font-weight: 700;
        color: var(--chord-color);
      }

      button.chord {
        background: none;
        border: 1px dashed color-mix(in srgb, currentColor 55%, transparent);
        border-radius: 6px;
        cursor: pointer;
      }

      button.chord.changed {
        background: color-mix(in srgb, var(--color-warning, #f1c40f) 35%, transparent);
        border: 1px solid var(--color-warning, #d4a017);
      }

      button.chord[aria-pressed='true'] {
        background: var(--button-bg, #2477ad);
        border: 1px solid var(--button-bg, #2477ad);
        color: var(--button-text, white);
      }

      button.chord:focus-visible {
        outline: 2px solid var(--focus-ring, #3498db);
        outline-offset: 2px;
      }

      span.chord {
        display: inline-flex;
        align-items: center;
        padding: 0;
      }

      .box {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
      }

      /* (16px at least: iOS zooms into a smaller one) */
      .field {
        flex: 1 1 6rem;
        width: auto;
        min-width: 0;
        font-size: max(16px, var(--font-ui));
        font-weight: 600;
      }

      .none {
        padding: 0.55rem 0.9rem;
        font-size: var(--font-ui-small);
      }

      p {
        margin: 0.5rem 0 0;
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }

      .error {
        color: var(--color-danger);
      }
    `,
  ]

  constructor() {
    super()
    this.line = {
      units: [],
      frame: { key: '', capo: 0, nashville: false, nashvilleMinor: DEFAULT_NASHVILLE_MINOR },
    }
    this.sungIn = () => []
    this._chosen = ''
    this._typed = new Map()
    this._wrong = false
  }

  /** Those that can be changed, by which of the sheet's each is (one that is printed once can be in the line twice) */
  get #chords(): Map<string, { at: ChordAt; shown: string }> {
    return new Map(
      this.line.units
        .flat()
        .flatMap(({ at, chord }) => (at ? [[chordId(at), { at, shown: chord }]] : []))
    )
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has('line')) return
    const ids = [...this.#chords.keys()]
    const { held } = this.line
    this._chosen = held && ids.includes(held) ? held : (ids[0] ?? '')
    this._typed = new Map()
    this._wrong = false
  }

  /** Go to the box, to type over what is in it */
  async edit(): Promise<void> {
    await this.updateComplete
    const field = this.renderRoot.querySelector('input') as HTMLInputElement
    field.focus()
    field.select()
  }

  /** The chords that are to be others; null where one that was typed is no chord, which it goes to and says */
  take(): TypedChord[] | null {
    const taken: TypedChord[] = []
    for (const [id, { at, shown }] of this.#chords) {
      const typed = this._typed.get(id)?.trim()
      // (left as it was: it is not written again, which could name its notes another way)
      if (typed === undefined || typed === shown) continue
      const to = typed && readTyped(typed)
      if (to === null) {
        this._chosen = id
        this._wrong = true
        void this.edit()
        return null
      }
      if (to !== shown) taken.push({ at, to: to || null })
    }
    return taken
  }

  #type(text: string): void {
    this._typed = new Map(this._typed).set(this._chosen, text)
    this._wrong = false
  }

  #choose(id: string): void {
    this._chosen = id
    this._wrong = false
    void this.edit()
  }

  #piece({ lyrics, chord, at }: LinePiece, hasChords: boolean) {
    const id = at && chordId(at)
    const typed = id === undefined ? undefined : this._typed.get(id)?.trim()
    return html`<span class="piece">${
      id !== undefined
        ? html`<button
            type="button"
            class=${classMap({ chord: true, changed: typed !== undefined && typed !== chord })}
            aria-pressed=${id === this._chosen}
            aria-label=${typed === '' ? t('chord-none') : nothing}
            @click=${() => this.#choose(id)}
          >${typed === '' ? '–' : (typed ?? chord)}</button>`
        : hasChords
          ? html`<span class="chord">${chord}</span>`
          : nothing
    }<span class="lyrics">${lyrics}</span></span>`
  }

  override render() {
    const chosen = this.#chords.get(this._chosen)
    if (!chosen) return nothing
    const sungIn = this.sungIn(chosen.at)
    return html`
      <div class="line">
        ${this.line.units.map(unit => {
          const hasChords = unit.some(({ chord }) => chord)
          return html`<span class="unit">${unit.map(piece => this.#piece(piece, hasChords))}</span>`
        })}
      </div>
      <div class="box">
        <input
          class="field"
          type="text"
          aria-label=${t('chord-label')}
          aria-invalid=${this._wrong}
          autocapitalize="off"
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
          enterkeyhint="done"
          .value=${this._typed.get(this._chosen) ?? chosen.shown}
          @input=${(event: Event) => this.#type((event.target as HTMLInputElement).value)}
        />
        <button class="btn none" type="button" @click=${() => this.#type('')}>${t('chord-none')}</button>
      </div>
      ${this._wrong ? html`<p class="error" role="alert">${t('chord-wrong')}</p>` : nothing}
      ${sungIn.length > 1 ? html`<p class="sung-in">${t('chord-sung-in', { sections: nameList([...new Set(sungIn)]) })}</p>` : nothing}
    `
  }
}

customElements.define('line-chords', LineChordsEditor)

declare global {
  interface HTMLElementTagNameMap {
    'line-chords': LineChordsEditor
  }
}
