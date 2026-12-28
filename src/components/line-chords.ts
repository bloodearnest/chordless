import { css, html, LitElement, nothing, type PropertyValues } from 'lit'
import { classMap } from 'lit/directives/class-map.js'
import type { LineChanges, LineChords, LinePiece } from '../js/line-chords.ts'
import { type ChordAt, chordId } from '../js/sheet-chords.ts'
import { divide, type LineWord, type WordProblem, wordId } from '../js/sheet-words.ts'
import { t } from '../js/text.ts'
import { DEFAULT_NASHVILLE_MINOR } from '../js/transpose.ts'
import { readTyped } from '../js/typed-chord.ts'
import { nameList } from '../js/utils/name-list.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'

/** What can be chosen in a line, and is typed in the box: a chord as it is shown, or a word */
type Part = { shown: string; sungIn: string[] } & (
  | { at: ChordAt; word?: undefined }
  | { word: LineWord }
)

/** Why what is typed cannot be: it is no chord, or it cannot go on the word's notes */
type Wrong = 'chord' | WordProblem

/**
 * The chords of a line over its words, to change either (docs/CHART_EDITOR.md, "Press and hold"): one is chosen with a tap, and typed in the
 * box below, a chord as the person sees the chords. Several can be changed before `take` is asked for them.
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
  /** What is in the box (`chordId`, `wordId`) */
  declare _chosen: string
  /** What is typed for those that were touched: nothing, for a chord, is no chord */
  declare _typed: ReadonlyMap<string, string>
  /** What is typed for the chosen one cannot be */
  declare _wrong: Wrong | null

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

      .word {
        margin: 0;
        padding: 0.3rem 0;
        font: inherit;
        color: inherit;
        background: none;
        border: none;
        border-bottom: 1px dashed color-mix(in srgb, currentColor 45%, transparent);
        cursor: pointer;
      }

      .word.changed {
        background: color-mix(in srgb, var(--color-warning, #f1c40f) 35%, transparent);
      }

      .word[aria-pressed='true'] {
        border-radius: 4px;
        background: var(--button-bg, #2477ad);
        color: var(--button-text, white);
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

      button.chord:focus-visible,
      .word:focus-visible {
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
    this._wrong = null
  }

  /** Those that can be changed (one that is printed once can be in the line twice), the chords first */
  get #parts(): Map<string, Part> {
    const pieces = this.line.units.flat()
    const chords = pieces.flatMap(({ at, chord }): [string, Part][] =>
      at ? [[chordId(at), { at, shown: chord, sungIn: this.sungIn(at) }]] : []
    )
    const words = pieces.flatMap(({ word }): [string, Part][] =>
      word ? [[wordId(word.at), { word, shown: word.parts.join(''), sungIn: word.sungIn }]] : []
    )
    return new Map([...chords, ...words])
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has('line')) return
    const ids = [...this.#parts.keys()]
    const { held } = this.line
    this._chosen = held && ids.includes(held) ? held : (ids[0] ?? '')
    this._typed = new Map()
    this._wrong = null
  }

  /** Go to the box, to type over what is in it */
  async edit(): Promise<void> {
    await this.updateComplete
    const field = this.renderRoot.querySelector('input') as HTMLInputElement
    field.focus()
    field.select()
  }

  /** The chords and words that are to be others; null where one that was typed cannot be, which it goes to and says */
  take(): LineChanges | null {
    const taken: LineChanges = { chords: [], words: [] }
    for (const [id, part] of this.#parts) {
      const typed = this._typed.get(id)?.trim()
      // (left as it was: it is not written again, which could name a chord's notes another way)
      if (typed === undefined || typed === part.shown) continue
      const wrong = part.word
        ? this.#word(typed, part.word, taken)
        : this.#chord(typed, part, taken)
      if (!wrong) continue
      this._chosen = id
      this._wrong = wrong
      void this.edit()
      return null
    }
    return taken
  }

  #chord(typed: string, { at, shown }: Part & { at: ChordAt }, taken: LineChanges): Wrong | null {
    const to = typed && readTyped(typed)
    if (to === null) return 'chord'
    if (to !== shown) taken.chords.push({ at, to: to || null })
    return null
  }

  #word(typed: string, { at, parts }: LineWord, taken: LineChanges): Wrong | null {
    const to = divide(typed, parts)
    if (typeof to === 'string') return to
    taken.words.push({ word: at, shown: parts, to })
    return null
  }

  #type(text: string): void {
    this._typed = new Map(this._typed).set(this._chosen, text)
    this._wrong = null
  }

  #choose(id: string): void {
    this._chosen = id
    this._wrong = null
    void this.edit()
  }

  #typedFor(id: string | undefined): string | undefined {
    return id === undefined ? undefined : this._typed.get(id)?.trim()
  }

  #chordOf({ chord, at }: LinePiece) {
    if (!at) return html`<span class="chord">${chord}</span>`
    const id = chordId(at)
    const typed = this.#typedFor(id)
    return html`<button
      type="button"
      class=${classMap({ chord: true, changed: typed !== undefined && typed !== chord })}
      aria-pressed=${id === this._chosen}
      aria-label=${typed === '' ? t('chord-none') : nothing}
      @click=${() => this.#choose(id)}
    >${typed === '' ? '–' : (typed ?? chord)}</button>`
  }

  /** The words of a piece, which can be a part of one, with a chord on the next: a word that is typed is all in its first */
  #lyricsOf({ lyrics, word }: LinePiece, isFirst: boolean) {
    if (!word) return html`<span class="lyrics">${lyrics}</span>`
    const id = wordId(word.at)
    const typed = this.#typedFor(id)
    const shown = word.parts.join('')
    const isChanged = typed !== undefined && typed !== shown
    // (hyphens say where a word divides, and are not shown in it)
    const text = word.parts.length > 1 ? typed?.replaceAll('-', '') : typed
    if (isChanged && !isFirst)
      return html`<span class="lyrics">${/\s$/.test(lyrics) ? ' ' : ''}</span>`
    const gap = /\s*$/.exec(lyrics)?.[0]
    return html`<span class="lyrics"><button
      type="button"
      class=${classMap({ word: true, changed: isChanged })}
      aria-pressed=${id === this._chosen}
      tabindex=${isFirst ? nothing : '-1'}
      @click=${() => this.#choose(id)}
    >${isChanged ? text || '–' : lyrics.trim()}</button>${gap}</span>`
  }

  #why(wrong: Wrong, { word }: Part) {
    const count = word?.parts.length ?? 0
    const said = {
      chord: () => t('chord-wrong'),
      word: () => t('word-wrong'),
      divide: () => t('word-divide', { count }),
      notes: () => `${t('word-divide', { count })} ${t('word-notes')}`,
    }
    return html`<p class="error" role="alert">${said[wrong]()}</p>`
  }

  override render() {
    const chosen = this.#parts.get(this._chosen)
    if (!chosen) return nothing
    const { shown, sungIn, word } = chosen
    const pieces = this.line.units.flat()
    const isFirst = (piece: LinePiece) => pieces.find(each => each.word === piece.word) === piece
    return html`
      <div class="line">
        ${this.line.units.map(unit => {
          const hasChords = unit.some(({ chord }) => chord)
          return html`<span class="unit">${unit.map(
            piece =>
              html`<span class="piece">${hasChords ? this.#chordOf(piece) : nothing}${this.#lyricsOf(piece, isFirst(piece))}</span>`
          )}</span>`
        })}
      </div>
      <div class="box">
        <input
          class="field"
          type="text"
          aria-label=${t(word ? 'word-label' : 'chord-label')}
          aria-invalid=${this._wrong !== null}
          autocapitalize="off"
          autocomplete="off"
          autocorrect="off"
          spellcheck=${word ? 'true' : 'false'}
          enterkeyhint="done"
          .value=${this._typed.get(this._chosen) ?? shown}
          @input=${(event: Event) => this.#type((event.target as HTMLInputElement).value)}
        />
        ${word ? nothing : html`<button class="btn none" type="button" @click=${() => this.#type('')}>${t('chord-none')}</button>`}
      </div>
      ${this._wrong ? this.#why(this._wrong, chosen) : nothing}
      ${sungIn.length > 1 ? html`<p class="sung-in">${t(word ? 'word-sung-in' : 'chord-sung-in', { sections: nameList([...new Set(sungIn)]) })}</p>` : nothing}
    `
  }
}

customElements.define('line-chords', LineChordsEditor)

declare global {
  interface HTMLElementTagNameMap {
    'line-chords': LineChordsEditor
  }
}
