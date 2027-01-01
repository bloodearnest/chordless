import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { RangeNote } from '../js/chart/voice-range.ts'
import { DialogPopup } from '../js/dialog-popup.ts'
import { t } from '../js/text.ts'
import { placeUnder } from '../js/utils/place-under.ts'
import { popupHeadingStyles, renderPopupHeading, type WhoHas } from './popup-heading.ts'
import { rangeBadge, rangeBadgeStyles } from './range-badge.ts'

/**
 * OptionPicker: a label and a value which, in edit mode, is a button opening
 * a popup of options to choose from (a modal <dialog>: see DialogPopup). key-selector and capo-selector extend
 * it, giving their options and the event they send:
 *
 *   _options() { return [{ value, label, hint }] }
 *   _changeEvent(value) { return new KeyChangeEvent(value) }
 *
 * Outside edit mode the value is plain text. Choosing a different option
 * closes the popup and sends a ChangeEvent with the chosen value; the owner
 * sets value in response.
 *
 * With `popup-only` it is the popup alone: what shows the value opens it, with openFrom(button).
 *
 * Colours follow the text colour (--header-text, for the navy header), so a
 * light context can restyle it by setting --header-text and --header-bg.
 *
 * @property {String} label - Shown before the value, with a colon (optional)
 * @property {Boolean} editMode - Whether the value can be changed (attribute edit-mode)
 */
/** One choice in the popup */
export interface PickerOption<V> {
  value: V
  label: string
  hint: string
  /** How the option fares for the melody's range (key-selector), shown by a coloured badge whose icon says which way, not by colour alone */
  range?: RangeNote
  /** The melody's lowest and highest note in this key, by name: the ends that are out of range stand out a little */
  notes?: { low: string; high: string }
}

export abstract class OptionPicker<V extends string | number> extends LitElement {
  static override properties = {
    label: { type: String },
    editMode: { type: Boolean, attribute: 'edit-mode', reflect: true },
    popupOnly: { type: Boolean, attribute: 'popup-only' },
    who: { type: String },
  }

  declare label: string
  declare editMode: boolean
  /** The value and its button are not shown: another control has them, and opens the popup */
  declare popupOnly: boolean
  /** Who has the change, said over the options of one that is the popup alone; '' where there is nobody else */
  declare who: WhoHas
  /** The current value; the subclasses declare their properties and set a default */
  declare value: V

  _button: Ref<HTMLButtonElement>
  _popup: DialogPopup
  /** What the popup was opened from, if not its own button */
  #from: HTMLElement | null = null

  static override styles = [
    rangeBadgeStyles,
    popupHeadingStyles,
    css`
    :host {
      display: contents;
    }

    .meta-label {
      opacity: 0.8;
      font-size: var(--font-ui-small);
      color: var(--header-text, #fff);
      margin: 0;
    }

    .picker-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 2.5rem;
      min-height: 2.5rem;
      padding: 0.4rem 0.6rem;
      border: 2px solid transparent;
      border-radius: 6px;
      background: transparent;
      color: var(--header-text, #fff);
      font-family: inherit;
      font-size: var(--font-ui);
      text-align: center;
      white-space: nowrap;
      cursor: default;
      pointer-events: none;
      transition: all 0.2s;
    }

    /* In edit mode, it looks and behaves like a button */
    :host([edit-mode]) .picker-button {
      background-color: color-mix(in srgb, currentColor 20%, transparent);
      border-color: color-mix(in srgb, currentColor 30%, transparent);
      cursor: pointer;
      pointer-events: auto;
    }

    .picker-popover {
      margin: 0;
      inset: unset;
      /* A host may be non-interactive (song-card's controls, outside edit mode); the popup is not */
      pointer-events: auto;
      max-height: 70dvh;
      overflow-y: auto;
      padding: 0.5rem;
      border: 2px solid color-mix(in srgb, currentColor 30%, transparent);
      border-radius: 8px;
      background-color: var(--header-bg, #2c3e50);
      color: var(--header-text, #fff);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    }

    .picker-popover::backdrop {
      background-color: rgba(0, 0, 0, 0.3);
    }

    .picker-option {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
      width: 100%;
      padding: 0.75rem 1rem;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: inherit;
      font-family: inherit;
      font-size: var(--font-ui);
      text-align: left;
      white-space: nowrap;
      cursor: pointer;
      transition: background-color 0.2s;
    }

    /* (not one of the list: over it, with a line between) */
    .back {
      margin-bottom: 0.35rem;
      border-radius: 6px 6px 0 0;
      border-bottom: 1px solid color-mix(in srgb, currentColor 30%, transparent);
    }

    .picker-option:hover {
      background-color: color-mix(in srgb, currentColor 20%, transparent);
    }

    .picker-option.selected {
      background-color: color-mix(in srgb, currentColor 30%, transparent);
    }

    .option-hint {
      color: color-mix(in srgb, currentColor 60%, transparent);
    }

    .option-end {
      display: inline-flex;
      align-items: center;
      gap: 1rem;
    }

    /* (the hints and the notes have a width of their own, so the columns line up from row to row) */
    .option-hint {
      min-width: 2ch;
      text-align: right;
    }

    /* Supporting information: smaller and quieter than the key, which is what is being chosen */
    .option-notes {
      min-width: 9ch;
      color: color-mix(in srgb, currentColor 70%, transparent);
      font-size: 0.7em;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }

    /* The note that is out of range is in the full text colour. So is all of it on a lighter row
       (the key in use, or one pointed at), where muted text fails the contrast check */
    .option-notes .out,
    .picker-option:hover .option-notes,
    .picker-option.selected .option-notes {
      color: var(--header-text, #fff);
    }

  `,
  ]

  constructor() {
    super()
    this._button = createRef()
    this._popup = new DialogPopup(this, { position: dialog => this._positionPopover(dialog) })
    this.label = ''
    this.editMode = false
    this.popupOnly = false
    this.who = ''
  }

  /** Open the popup under another control's button, which has the focus again when it closes */
  openFrom(button: HTMLElement): void {
    this.#from = button
    this._popup.show()
    // (it keeps where it was scrolled to, from the time before)
    this._popup.element?.scrollTo(0, 0)
  }

  /** The options: [{value, label, hint}] (subclasses implement it) */
  abstract _options(): PickerOption<V>[]

  /** The event sent when a different option is chosen (subclasses implement it) */
  abstract _changeEvent(value: V): Event

  /** The value as shown on the button */
  _displayValue(): string | number {
    return this.value ?? '-'
  }

  _choose(value: V): void {
    if (value === this.value) return
    this._popup.close()
    this.dispatchEvent(this._changeEvent(value))
  }

  /** The value that is the song's own, where another is in use: offered over the options */
  _original(): V | null {
    return null
  }

  /**
   * As the popup opens, put it under the button, or above it if there's
   * more room there, kept within the screen
   */
  _positionPopover(popover: HTMLDialogElement): void {
    const from = this.#from ?? this._button.value
    if (from) placeUnder(popover, from)
  }

  override willUpdate(changed: Map<string, unknown>): void {
    // Edit mode ended with the popup open: its owner may now be hidden, so don't leave it stranded
    if (changed.has('editMode') && !this.editMode) this._popup.close()
  }

  /** An option said in words, for a screen reader: 'A +2, E4–F#5, too high' (with the text it shows, as it must) */
  _spoken(option: PickerOption<V>, range: RangeNote): string {
    const key = [option.label, option.hint].filter(Boolean).join(' ')
    const notes = option.notes ? `, ${option.notes.low}–${option.notes.high}` : ''
    return `${key}${notes}, ${range.words || t('range-in-range')}`
  }

  /** The lowest and highest note, the end that is out of range marked */
  _renderNotes(notes: { low: string; high: string }, range: RangeNote | undefined) {
    const highOut = range?.direction === 'high' || range?.direction === 'both'
    const lowOut = range?.direction === 'low' || range?.direction === 'both'
    return html`<span class="option-notes"
      ><span class=${lowOut ? 'out' : ''}>${notes.low}</span>–<span class=${highOut ? 'out' : ''}>${notes.high}</span></span
    >`
  }

  #renderButton() {
    return html`
      ${this.label ? html`<span class="meta-label">${this.label}:</span>` : ''}
      <button
        ${ref(this._button)}
        class="picker-button"
        type="button"
        aria-haspopup="listbox"
        aria-label=${this.label ? `${this.label}: ${this._displayValue()}` : nothing}
        aria-expanded=${this._popup.isOpen ? 'true' : 'false'}
        @click=${() => this._popup.toggle()}
      >
        ${this._displayValue()}
      </button>
    `
  }

  override render() {
    const options = this._options()
    const original = this._original()
    return html`
      ${this.popupOnly ? nothing : this.#renderButton()}
      <dialog
        id="options"
        ${ref(this._popup.ref)}
        class="picker-popover"
        aria-label=${this.label || t('selector-options')}
        @click=${this._popup.onClick}
        @close=${this._popup.onClose}
      >
        ${this.popupOnly ? renderPopupHeading(this.label, this.who) : nothing}
        ${
          original === null
            ? nothing
            : html`<button class="picker-option back" type="button" @click=${() => this._choose(original)}>
              ${t('selector-back-to', { value: String(original) })}
            </button>`
        }
        <div role="listbox" aria-label=${this.label || t('selector-options')}>
          ${options.map(
            option => html`
              <button
                type="button"
                role="option"
                class="picker-option ${option.value === this.value ? 'selected' : ''}"
                aria-selected=${option.value === this.value ? 'true' : 'false'}
                aria-label=${option.range ? this._spoken(option, option.range) : nothing}
                @click=${() => this._choose(option.value)}
              >
                <span class="option-label">${option.label}</span>
                <span class="option-end">
                  <span class="option-hint">${option.hint}</span>
                  ${option.notes ? this._renderNotes(option.notes, option.range) : nothing}
                  ${option.range ? rangeBadge(option.range) : nothing}
                </span>
              </button>
            `
          )}
        </div>
      </dialog>
    `
  }
}
