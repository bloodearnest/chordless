import { css, html, LitElement } from 'lit'
import { tuningLabel } from '../js/chart/tuning.ts'
import { t } from '../js/text.ts'
import { forEveryoneStyles } from './shared-styles.ts'

/** The key/BPM box was pressed in edit mode, to open the song settings */
export class SongSettingsClickEvent extends Event {
  static readonly type = 'musical-metadata:settings-click'
  constructor() {
    super(SongSettingsClickEvent.type, { bubbles: true, composed: true })
  }
}

/**
 * MusicalMetadataDisplay component
 *
 * Displays musical metadata (key, capo, BPM, time signature) for a song.
 * In normal mode: read-only display
 * In edit mode: becomes a clickable button that triggers the song settings popover
 *
 * Properties:
 * @property {string} keyValue - Current key (e.g., "C", "G")
 * @property {number} capoValue - Current capo position (0 means no capo)
 * @property {number} bpm - Beats per minute
 * @property {string} timeSignature - Time signature (e.g., "4/4")
 * @property {boolean} editMode - Whether in edit mode
 * @property {boolean} everyone - Whether its settings (the key, the tempo) are changed for everyone: said in edit mode
 *
 * Events:
 * @fires SongSettingsClickEvent - When clicked in edit mode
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
    everyone: { type: Boolean },
  }

  declare keyValue: string
  declare capoValue: number
  /** How far down the guitar is tuned (0: standard), docs/PERSONAL_LAYER.md */
  declare tuning: number
  /** The instrument pitch, in words ("B♭"), or '' for concert pitch (docs/PERSONAL_LAYER.md) */
  declare instrument: string
  declare bpm: number | null
  declare timeSignature: string
  declare editMode: boolean
  declare everyone: boolean

  static override styles = [
    forEveryoneStyles,
    css`
    :host {
      display: inline-flex;
    }

    .metadata-container {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: var(--font-ui-small);
      white-space: nowrap;
      color: var(--header-text, #fff);
      background: transparent;
      border: 2px solid transparent;
      border-radius: 6px;
      padding: 0.2rem 0.45rem;
      /* (not "all": a change of size, from the window or the text size, is not animated, so the
         header's height, which the song under it follows, is never between two) */
      transition:
        background-color 0.2s,
        border-color 0.2s;
      cursor: default;
    }

    /* In edit mode, make it look like a button */
    :host([edit-mode]) .metadata-container {
      background-color: color-mix(in srgb, currentColor 20%, transparent);
      border-color: color-mix(in srgb, currentColor 30%, transparent);
      cursor: pointer;
    }

    :host([edit-mode]) .metadata-container:hover {
      background-color: color-mix(in srgb, currentColor 30%, transparent);
      border-color: color-mix(in srgb, currentColor 50%, transparent);
    }

    :host([edit-mode]) .metadata-container:focus {
      outline: none;
      background-color: color-mix(in srgb, currentColor 30%, transparent);
      border-color: var(--header-text, #fff);
    }

    .meta-item {
      display: flex;
      align-items: center;
      gap: 0.3rem;
    }

    .meta-label {
      opacity: 0.8;
      font-size: var(--font-ui-small);
      color: var(--header-text, #fff);
    }

    .meta-value {
      color: var(--header-text, #fff);
      font-size: var(--font-ui-small);
    }

    /* On a phone it is the header's second row, whose name row (under the title) it must match in height */
    @media (max-width: 47.99rem) {
      .metadata-container,
      .meta-label,
      .meta-value {
        font-size: var(--font-ui);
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
    this.everyone = false
  }

  _handleClick() {
    if (this.editMode) {
      this.dispatchEvent(new SongSettingsClickEvent())
    }
  }

  _handleKeyDown(e: KeyboardEvent) {
    if (this.editMode && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      this._handleClick()
    }
  }

  override render() {
    const isMarked = this.editMode && this.everyone
    const open = isMarked
      ? t('label-for-everyone', { label: t('song-settings-open') })
      : t('song-settings-open')
    return html`
      <div
        class=${isMarked ? 'metadata-container for-everyone' : 'metadata-container'}
        @click=${this._handleClick}
        @keydown=${this._handleKeyDown}
        tabindex="${this.editMode ? '0' : '-1'}"
        role="${this.editMode ? 'button' : 'group'}"
        aria-label="${this.editMode ? open : 'Song information'}"
      >
        ${
          this.keyValue
            ? html`
              <div class="meta-item">
                <span class="meta-label">Key:</span>
                <span class="meta-value">${this.keyValue}</span>
              </div>
            `
            : ''
        }
        ${
          this.capoValue > 0
            ? html`
              <div class="meta-item">
                <span class="meta-label">Capo:</span>
                <span class="meta-value">${this.capoValue}</span>
              </div>
            `
            : ''
        }
        ${
          this.instrument
            ? html`
              <div class="meta-item">
                <span class="meta-label">Instrument:</span>
                <span class="meta-value">${this.instrument}</span>
              </div>
            `
            : ''
        }
        ${
          this.tuning > 0
            ? html`
              <div class="meta-item">
                <span class="meta-label">Tuning:</span>
                <span class="meta-value">${tuningLabel(this.tuning)}</span>
              </div>
            `
            : ''
        }
        ${
          this.bpm
            ? html`
              <div class="meta-item">
                <span class="meta-label">BPM:</span>
                <span class="meta-value">${this.bpm}</span>
              </div>
            `
            : ''
        }
        ${
          this.timeSignature
            ? html`
              <div class="meta-item">
                <span class="meta-label">Time:</span>
                <span class="meta-value">${this.timeSignature}</span>
              </div>
            `
            : ''
        }
      </div>
    `
  }
}

customElements.define('musical-metadata-display', MusicalMetadataDisplay)

declare global {
  interface HTMLElementTagNameMap {
    'musical-metadata-display': MusicalMetadataDisplay
  }
}

declare global {
  interface GlobalEventHandlersEventMap {
    [SongSettingsClickEvent.type]: SongSettingsClickEvent
  }
}
