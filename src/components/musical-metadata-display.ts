import { css, html, LitElement, nothing } from 'lit'
import { pitchShort } from '../js/chart/instrument-pitch.ts'
import { tuningLabel } from '../js/chart/tuning.ts'
import { t } from '../js/text.ts'
import type { OptionPicker } from './option-picker.ts'
import { forEveryoneStyles } from './shared-styles.ts'
import type { TempoPopover } from './tempo-popover.ts'

/** What can be changed from here, each by what is slotted in under its name */
export type MetadataControl = 'key' | 'tempo' | 'pitch' | 'capo'

type Popup = OptionPicker<string | number> | TempoPopover

/** One thing said of the song */
interface Item {
  name: string
  /** '' where there is none: said only as a button, which can set it */
  value: string
  control?: MetadataControl
  /** It gives way first where there is little room */
  isLeast?: boolean
}

/**
 * What a song is played in, in the header: its key, then what the person plays that key with (capo, tuning, instrument pitch), its time and its
 * tempo. In edit mode each that can be changed is a button where it stands, that opens its popup, which is slotted in (a picker with
 * `popup-only`, and <tempo-popover>).
 *
 * Usage:
 *   <musical-metadata-display .keyValue=${'G'} .changeable=${['key']}>
 *     <key-selector slot="key" popup-only></key-selector>
 *   </musical-metadata-display>
 */
export class MusicalMetadataDisplay extends LitElement {
  static override properties = {
    keyValue: { type: String, attribute: 'key-value' },
    capoValue: { type: Number, attribute: 'capo-value' },
    tuning: { type: Number },
    instrument: { type: String },
    bpm: { type: Number },
    timeSignature: { type: String, attribute: 'time-signature' },
    editMode: { type: Boolean, attribute: 'edit-mode', reflect: true },
    changeable: { attribute: false },
    everyone: { type: Boolean },
  }

  declare keyValue: string
  /** The capo, 0 for none */
  declare capoValue: number
  /** How far down the guitar is tuned (0: standard), docs/PERSONAL_LAYER.md */
  declare tuning: number
  /** The instrument pitch, in words ("B♭"), or '' for concert pitch (docs/PERSONAL_LAYER.md) */
  declare instrument: string
  declare bpm: number | null
  declare timeSignature: string
  declare editMode: boolean
  /** What the person may change here, in edit mode */
  declare changeable: MetadataControl[]
  /** The key and the tempo are changed for everyone: said in edit mode */
  declare everyone: boolean

  static override styles = [
    forEveryoneStyles,
    css`
    :host {
      display: inline-flex;
      min-width: 0;
    }

    .metadata-container {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.25rem;
      min-width: 0;
      color: var(--header-text, #fff);
      font-size: var(--font-ui-small);
      white-space: nowrap;
    }

    .meta-item {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      box-sizing: border-box;
      margin: 0;
      padding: 0.2rem 0.25rem;
      border: 2px solid transparent;
      border-radius: 6px;
      background: transparent;
      color: inherit;
      font: inherit;
    }

    /* To read, they are close together: room round each is for a button (the first stays where it is as one) */
    :host(:not([edit-mode])) .metadata-container {
      gap: 0.7rem;
      padding-inline: calc(0.25rem + 2px);
    }

    :host(:not([edit-mode])) .meta-item {
      padding-inline: 0;
      border-inline: 0;
    }

    button.meta-item {
      min-height: var(--header-button, 2.5rem);
      border-color: color-mix(in srgb, currentColor 30%, transparent);
      background-color: color-mix(in srgb, currentColor 20%, transparent);
      cursor: pointer;
    }

    button.meta-item:hover {
      background-color: color-mix(in srgb, currentColor 30%, transparent);
      border-color: color-mix(in srgb, currentColor 50%, transparent);
    }

    button.meta-item:focus-visible {
      outline: none;
      background-color: color-mix(in srgb, currentColor 30%, transparent);
      border-color: var(--header-text, #fff);
    }

    .meta-label {
      opacity: 0.8;
    }

    /* On a phone it is the header's second row, whose name row (under the title) it must match in height */
    @media (max-width: 47.99rem) {
      .metadata-container {
        font-size: var(--font-ui);
      }
    }

    /* The narrowest phones: the room is for what can be changed */
    @media (max-width: 22.49rem) {
      :host([edit-mode]) .least {
        display: none;
      }
    }
  `,
  ]

  constructor() {
    super()
    this.keyValue = ''
    this.capoValue = 0
    this.tuning = 0
    this.instrument = ''
    this.bpm = null
    this.timeSignature = ''
    this.editMode = false
    this.changeable = []
    this.everyone = false
  }

  /** Open what changes it, under its button */
  #open(control: MetadataControl, button: HTMLElement): void {
    const slot = this.renderRoot.querySelector<HTMLSlotElement>(`slot[name="${control}"]`)
    const popup = slot?.assignedElements()[0] as Popup | undefined
    popup?.openFrom(button)
  }

  #items(): Item[] {
    return [
      { name: t('selector-key'), value: this.keyValue, control: 'key' },
      {
        name: t('selector-capo'),
        value: this.capoValue > 0 ? String(this.capoValue) : '',
        control: 'capo',
      },
      { name: t('selector-tuning'), value: this.tuning > 0 ? tuningLabel(this.tuning) : '' },
      { name: t('selector-instrument'), value: this.instrument, control: 'pitch' },
      { name: t('metadata-time'), value: this.timeSignature, isLeast: true },
      { name: t('metadata-bpm'), value: this.bpm ? String(this.bpm) : '', control: 'tempo' },
    ]
  }

  /** What a button says where there is no value */
  #none(control: MetadataControl): string {
    if (control === 'capo') return '0'
    return control === 'pitch' ? pitchShort('concert') : '–'
  }

  #renderItem({ name, value, control, isLeast }: Item) {
    if (!control || !this.editMode || !this.changeable.includes(control)) {
      if (!value) return nothing
      return html`<span class="meta-item ${isLeast ? 'least' : ''}"
        ><span class="meta-label">${name}:</span> <span class="meta-value">${value}</span></span
      >`
    }
    const said = value || this.#none(control)
    const isEveryones = this.everyone && (control === 'key' || control === 'tempo')
    const label = `${name}: ${said}`
    return html`<button
      type="button"
      class="meta-item ${isEveryones ? 'for-everyone' : ''}"
      data-control=${control}
      aria-haspopup=${control === 'tempo' ? 'dialog' : 'listbox'}
      aria-label=${isEveryones ? t('label-for-everyone', { label }) : label}
      @click=${(event: Event) => this.#open(control, event.currentTarget as HTMLElement)}
    ><span class="meta-label">${name}:</span> <span class="meta-value">${said}</span></button>`
  }

  override render() {
    return html`
      <div class="metadata-container" role="group" aria-label=${t('metadata-label')}>
        ${this.#items().map(item => this.#renderItem(item))}
      </div>
      <slot name="key"></slot>
      <slot name="tempo"></slot>
      <slot name="pitch"></slot>
      <slot name="capo"></slot>
    `
  }
}

customElements.define('musical-metadata-display', MusicalMetadataDisplay)

declare global {
  interface HTMLElementTagNameMap {
    'musical-metadata-display': MusicalMetadataDisplay
  }
}
