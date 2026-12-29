import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { RangeNote } from '../js/chart/voice-range.ts'
import { DialogPopup } from '../js/dialog-popup.ts'
import { t } from '../js/text.ts'
import { frameBounds } from '../js/utils/frame.ts'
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
 * Colours follow the text colour (--header-text, for the navy header), so a
 * light context can restyle it by setting --header-text and --header-bg.
 *
 * @property {String} label - Shown before the value, with a colon (optional)
 * @property {Boolean} editMode - Whether the value can be changed (attribute edit-mode)
 */
/** The value was set (by the owner, after a change was chosen): what shows it elsewhere shows it again */
export class OptionPickerValueEvent extends Event {
  static readonly type = 'option-picker:value'
  constructor() {
    super(OptionPickerValueEvent.type, { bubbles: true, composed: true })
  }
}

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
  }

  declare label: string
  declare editMode: boolean
  /** The current value; the subclasses declare their properties and set a default */
  declare value: V

  _button: Ref<HTMLButtonElement>
  _popup: DialogPopup

  static override styles = [
    rangeBadgeStyles,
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

    /* (a host can make it bigger with --picker-button-size and --picker-button-width: song-settings-popover does) */
    .picker-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: var(--picker-button-width, 2.5rem);
      min-height: var(--picker-button-size, 2.5rem);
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

  /** The options, for a control that offers them in its own way (the song's bar) */
  choices(): PickerOption<V>[] {
    return this._options()
  }

  /** Choose an option as the popup does: the change is sent, and the owner sets the value */
  pick(value: V): void {
    this._choose(value)
  }

  /** The value as the button shows it */
  shown(): string | number {
    return this._displayValue()
  }

  override updated(changed: Map<string, unknown>): void {
    // (a control that shows the value its own way, the song's bar, hears that it changed)
    if (changed.has('value') && changed.get('value') !== undefined) {
      this.dispatchEvent(new OptionPickerValueEvent())
    }
  }

  /**
   * As the popup opens, put it under the button, or above it if there's
   * more room there, kept within the screen
   */
  _positionPopover(popover: HTMLDialogElement): void {
    const buttonElement = this._button.value
    if (!buttonElement) return
    const button = buttonElement.getBoundingClientRect()
    const margin = 8
    const height = popover.offsetHeight
    const below = window.innerHeight - button.bottom - margin
    const above = button.top - margin
    let top = below >= height || below >= above ? button.bottom + 4 : button.top - height - 4
    top = Math.max(margin, Math.min(top, window.innerHeight - height - margin))
    const frame = frameBounds()
    const left = Math.max(
      frame.left + margin,
      Math.min(button.left, frame.right - popover.offsetWidth - margin)
    )
    popover.style.top = `${top}px`
    popover.style.left = `${left}px`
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

  override render() {
    const options = this._options()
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
      <dialog
        id="options"
        ${ref(this._popup.ref)}
        class="picker-popover"
        aria-label=${this.label || t('selector-options')}
        @click=${this._popup.onClick}
        @close=${this._popup.onClose}
      >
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
