import { css, html, LitElement, nothing, type PropertyValues } from 'lit'
import { classMap } from 'lit/directives/class-map.js'
import type { LineChanges, LineChords, LinePiece, TypedChord } from '../js/chart/line-chords.ts'
import { readTyped } from '../js/chart/typed-chord.ts'
import { type ChordAt, chordId } from '../js/score/sheet-chords.ts'
import { changeLine, type WordProblem, withHyphens } from '../js/score/sheet-words.ts'
import { t } from '../js/text.ts'
import { nameList } from '../js/utils/name-list.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'

/**
 * The words of a line, and its chords, to change either (docs/CHART_EDITOR.md, "The song editor"): the words are typed in one box, with a hyphen where
 * one goes on to its next note; a chord is chosen with a tap, and typed as the person sees the chords. One is added at a syllable, each of which has a
 * "+" over it once that is asked for. All of it is taken at once (`take`).
 *
 *   <line-chords .line=${line} .sungIn=${at => ['Verse 1', 'Verse 2']}></line-chords>
 *
 * @element line-chords
 */
export class LineChordsEditor extends LitElement {
  static override properties = {
    line: { attribute: false },
    sungIn: { attribute: false },
    _words: { state: true },
    _problem: { state: true },
    _chosen: { state: true },
    _added: { state: true },
    _isAdding: { state: true },
    _typed: { state: true },
    _isWrong: { state: true },
  }

  declare line: LineChords
  /** The sections a chord is sung in, where that is more than once: it is printed once, and changes in them all */
  declare sungIn: (at: ChordAt) => string[]
  declare _words: string
  /** Why the words cannot go on their notes */
  declare _problem: WordProblem | null
  /** The chord in the box (`chordId`), or none */
  declare _chosen: string
  /** The chords that are added, by `chordId` */
  declare _added: ReadonlyMap<string, ChordAt>
  /** It is being asked where one goes */
  declare _isAdding: boolean
  /** What is typed for the chords that were touched: nothing is no chord */
  declare _typed: ReadonlyMap<string, string>
  /** What is typed for the chosen one is no chord */
  declare _isWrong: boolean

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      :host {
        display: block;
      }

      .words {
        margin-bottom: 0.75rem;
      }

      label,
      #chords {
        display: block;
        margin: 0 0 0.25rem;
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }

      b {
        font-weight: 600;
        color: var(--text-color);
      }

      label {
        font-weight: 600;
        color: var(--text-color);
      }

      /* The box is as tall as its text: a copy of that, not seen, is what gives it its height */
      .grows {
        display: grid;
      }

      .grows::after {
        content: attr(data-text) ' ';
        visibility: hidden;
        white-space: pre-wrap;
      }

      .grows::after,
      .grows textarea {
        grid-area: 1 / 1;
        box-sizing: border-box;
        min-width: 0;
        width: 100%;
        padding: 0.5rem 0.6rem;
        border: 1px solid var(--border-color, #d5dbdb);
        font: inherit;
        font-size: max(16px, var(--font-ui));
        line-height: 1.35;
        overflow-wrap: anywhere;
      }

      .grows textarea {
        resize: none;
        overflow: hidden;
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
      .box .field {
        flex: 1 1 6rem;
        width: auto;
        min-width: 0;
        font-size: max(16px, var(--font-ui));
        font-weight: 600;
      }

      button.chord.add {
        min-width: 1.9rem;
        padding: 0;
        margin-right: 0.2rem;
        color: var(--button-bg, #2477ad);
      }

      .add-chord {
        margin-top: 0.6rem;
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
      places: [],
      words: [],
    }
    this.sungIn = () => []
    this._words = ''
    this._problem = null
    this._chosen = ''
    this._added = new Map()
    this._isAdding = false
    this._typed = new Map()
    this._isWrong = false
  }

  /** The chords that can be changed, by which of the sheet's each is (one that is printed once can be in the line twice) */
  get #chords(): Map<string, { at: ChordAt; shown: string }> {
    return new Map([
      ...this.line.units
        .flat()
        .flatMap(({ at, chord }): [string, { at: ChordAt; shown: string }][] =>
          at ? [[chordId(at), { at, shown: chord }]] : []
        ),
      ...[...this._added].map(([id, at]) => [id, { at, shown: '' }] as const),
    ])
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has('line')) return
    const { words } = this.line
    // (none is chosen in a line with words, which are what is most often wrong)
    this._chosen = words.length ? '' : ([...this.#chords.keys()][0] ?? '')
    this._added = new Map()
    this._isAdding = false
    this._typed = new Map()
    this._isWrong = false
    this._words = withHyphens(words)
    this._problem = null
  }

  /** Go to what is to be changed: the chord that is chosen, to type over it, or else the words */
  async edit(): Promise<void> {
    await this.updateComplete
    if (!this._chosen) return this.#box('textarea').focus()
    const field = this.#box('input')
    field.focus()
    field.select()
  }

  #box<K extends 'input' | 'textarea'>(name: K): HTMLElementTagNameMap[K] {
    return this.renderRoot.querySelector(name) as HTMLElementTagNameMap[K]
  }

  /** What is to be changed; null where something that was typed cannot be, which it goes to and says */
  take(): LineChanges | null {
    const words = changeLine(this._words, this.line.words)
    if (!Array.isArray(words)) {
      this._problem = words
      this.#box('textarea').focus()
      return null
    }
    const chords: TypedChord[] = []
    for (const [id, { at, shown }] of this.#chords) {
      const typed = this._typed.get(id)?.trim()
      // (left as it was: it is not written again, which could name its notes another way)
      if (typed === undefined || typed === shown) continue
      const to = typed && readTyped(typed)
      if (to === null) {
        this._chosen = id
        this._isWrong = true
        void this.edit()
        return null
      }
      if (to !== shown) chords.push({ at, to: to || null })
    }
    return { chords, words }
  }

  #type(text: string): void {
    this._typed = new Map(this._typed).set(this._chosen, text)
    this._isWrong = false
  }

  #choose(id: string): void {
    this._chosen = id
    this._isWrong = false
    void this.edit()
  }

  /** Ask where a chord goes, or no longer */
  #ask(isAdding: boolean): void {
    this._isAdding = isAdding
    this._chosen = ''
    this._isWrong = false
  }

  #add(at: ChordAt): void {
    this._isAdding = false
    this._added = new Map(this._added).set(chordId(at), at)
    this.#choose(chordId(at))
  }

  /** A syllable, with a place for a chord over it where there is none */
  #place({ lyrics, chord, free }: LinePiece) {
    return html`<span class="piece">${
      free
        ? html`<button
            type="button"
            class="chord add"
            aria-label=${t('chord-add-on', { word: lyrics.trim() })}
            @click=${() => this.#add(free)}
          >+</button>`
        : html`<span class="chord">${chord}</span>`
    }<span class="lyrics">${lyrics}</span></span>`
  }

  #piece({ lyrics, chord, at, free }: LinePiece, hasChords: boolean, hasLyrics: boolean) {
    // (one that was added, and has something typed or is being typed)
    const own = free && this._added.has(chordId(free)) ? free : undefined
    const isThere = own && (chordId(own) === this._chosen || this._typed.get(chordId(own))?.trim())
    const id = at ? chordId(at) : isThere ? chordId(own) : undefined
    const typed = id === undefined ? undefined : this._typed.get(id)?.trim()
    return html`<span class="piece">${
      id !== undefined
        ? html`<button
            type="button"
            class=${classMap({ chord: true, changed: typed !== undefined && typed !== chord })}
            aria-pressed=${id === this._chosen}
            aria-label=${(typed ?? chord) === '' ? t('chord-none') : nothing}
            @click=${() => this.#choose(id)}
          >${(typed ?? chord) || '–'}</button>`
        : hasChords
          ? html`<span class="chord">${chord}</span>`
          : nothing
    }${hasLyrics ? html`<span class="lyrics">${lyrics}</span>` : nothing}</span>`
  }

  #why({ kind, text, notes, pieces }: WordProblem) {
    const said = {
      word: () => t('words-wrong-word', { text }),
      divide: () => t('words-wrong-divide', { text, notes }),
      extra: () => `${t('words-wrong-extra', { text })} ${t('words-other-length')}`,
      missing: () => `${t('words-wrong-missing', { text, notes })} ${t('words-other-length')}`,
      notes: () => `${t('words-wrong-notes', { text, notes, pieces })} ${t('words-other-length')}`,
    }
    return html`<p class="error" role="alert">${said[kind]()}</p>`
  }

  #sungIn(sections: string[], message: 'chord-sung-in' | 'words-sung-in') {
    const names = [...new Set(sections)]
    return names.length > 1
      ? html`<p class="sung-in">${t(message, { sections: nameList(names) })}</p>`
      : nothing
  }

  #wordsBox() {
    const { words } = this.line
    if (!words.length) return nothing
    // (as many rows as it takes: `field-sizing` is not in every browser)
    return html`<div class="words">
      <label for="words">${t('words-label')}</label>
      <div class="grows" data-text=${this._words}><textarea
        id="words"
        class="field"
        rows="1"
        aria-describedby="words-hint"
        aria-invalid=${this._problem !== null}
        autocomplete="off"
        autocapitalize="off"
        enterkeyhint="done"
        .value=${this._words}
        @input=${(event: Event) => {
          this._words = (event.target as HTMLTextAreaElement).value
          this._problem = null
        }}
      ></textarea></div>
      ${this._problem ? this.#why(this._problem) : nothing}
      <p id="words-hint" ?hidden=${this._problem !== null}>${t('words-hint')}</p>
      ${this.#sungIn(
        words.filter(({ sungIn }) => sungIn.length > 1).flatMap(({ sungIn }) => sungIn),
        'words-sung-in'
      )}
    </div>`
  }

  #chordBox({ at, shown }: { at: ChordAt; shown: string }) {
    return html`<div class="box">
        <input
          class="field"
          type="text"
          aria-label=${t('chord-label')}
          aria-invalid=${this._isWrong}
          autocapitalize="off"
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
          enterkeyhint="done"
          .value=${this._typed.get(this._chosen) ?? shown}
          @input=${(event: Event) => this.#type((event.target as HTMLInputElement).value)}
        />
        <button class="btn none" type="button" @click=${() => this.#type('')}>${t('chord-none')}</button>
      </div>
      ${this._isWrong ? html`<p class="error" role="alert">${t('chord-wrong')}</p>` : nothing}
      ${this.#sungIn(this.sungIn(at), 'chord-sung-in')}`
  }

  override render() {
    const chords = this.#chords
    const chosen = chords.get(this._chosen)
    // (by its syllables once one is added, which can be inside a word)
    const units = this._added.size ? this.line.places : this.line.units
    const hasLyrics = units.flat().some(({ lyrics }) => lyrics.trim())
    const canAdd = this.line.places
      .flat()
      .some(({ free }) => free && !this._added.has(chordId(free)))
    if (this._isAdding)
      return html`${this.#wordsBox()}
        <div class="chords" role="group" aria-labelledby="chords">
          <p id="chords"><b>${t('chord-add-where')}</b> ${t('chord-add-tap')}</p>
          <div class="line">${this.line.places.map(
            unit => html`<span class="unit">${unit.map(piece => this.#place(piece))}</span>`
          )}</div>
          <button class="btn none" type="button" @click=${() => this.#ask(false)}>${t('chord-add-not')}</button>
        </div>`
    return html`
      ${this.#wordsBox()}
      ${
        chords.size || canAdd
          ? html`<div class="chords" role="group" aria-labelledby="chords">
              <p id="chords"><b>${t('chords-label')}</b> ${chords.size ? t('chords-hint') : nothing}</p>
              ${
                chords.size
                  ? html`<div class="line">
                ${units.map(unit => {
                  const hasChords = unit.some(({ chord, free }) => chord || free)
                  return html`<span class="unit">${unit.map(piece => this.#piece(piece, hasChords, hasLyrics))}</span>`
                })}
              </div>`
                  : nothing
              }
              ${chosen ? this.#chordBox(chosen) : nothing}
              ${canAdd ? html`<button class="btn none add-chord" type="button" @click=${() => this.#ask(true)}>${t('chord-add')}</button>` : nothing}
            </div>`
          : nothing
      }
    `
  }
}

customElements.define('line-chords', LineChordsEditor)

declare global {
  interface HTMLElementTagNameMap {
    'line-chords': LineChordsEditor
  }
}
