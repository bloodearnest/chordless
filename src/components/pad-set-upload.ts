import { css, html, LitElement, nothing } from 'lit'
import { ifDefined } from 'lit/directives/if-defined.js'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { derivePadSetName, listPadDestinations, uploadPadSet } from '../js/media/pad-set-service.ts'
import { defaultSpaceOf } from '../js/spaces/default-space.ts'
import { listSpaces } from '../js/spaces/space.ts'
import { t } from '../js/text.ts'
import { whatToSay } from '../js/utils/errors.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'

/** A pad set was uploaded (to this device and to Chordless when signed in) */
export class PadSetUploadedEvent extends Event {
  static readonly type = 'pad-set-upload:uploaded'
  constructor() {
    super(PadSetUploadedEvent.type, { bubbles: true, composed: true })
  }
}

/**
 * Uploading a pad set: a name, and a zip of the pads (all 12 keys). It is the form under the pad
 * select in the media player's settings, opened by the select's "Upload a new pad set…". The set is kept
 * on this device and uploaded to Chordless when the person is signed in.
 *
 * With more than one space on the device, "Save to" chooses where: a pad set is kept in a space's
 * folder, and for a team's is for everyone in it; it starts at the space the app is in.
 *
 * @fires PadSetUploadedEvent - when the set is uploaded
 */
export class PadSetUpload extends LitElement {
  static override properties = {
    _uploading: { state: true },
    _progress: { state: true },
    _error: { state: true },
    _padSetName: { state: true },
    _fileName: { state: true },
    _destinations: { state: true },
    _destination: { state: true },
  }

  declare _uploading: boolean
  /** Pads uploaded so far and in all, or null before the upload has got as far as the pads */
  declare _progress: { done: number; total: number } | null
  declare _error: string
  declare _padSetName: string
  declare _fileName: string
  /** Where a set can be saved: each space on the device that is on Chordless */
  declare _destinations: { spaceId: string; name: string; team: boolean }[]
  /** The space chosen to save to, or null when there is none to choose */
  declare _destination: string | null

  _fileInput: Ref<HTMLInputElement> = createRef()
  _selectedFile: File | null = null

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      :host {
        display: block;
      }

      form {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        margin-top: 0.75rem;
      }

      label {
        font-size: var(--font-ui);
        font-weight: 500;
      }

      .meta {
        font-size: var(--font-ui-small);
        opacity: 0.7;
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.75rem;
      }

      .status-message {
        font-size: var(--font-ui-small);
        padding: 0.4rem 0.5rem;
        border-radius: 4px;
      }

      .status-message.error {
        background: color-mix(in srgb, var(--color-danger, #e74c3c) 15%, transparent);
        border: 1px solid color-mix(in srgb, var(--color-danger, #e74c3c) 40%, transparent);
      }

      progress {
        width: 100%;
        height: 0.5rem;
      }
    `,
  ]

  constructor() {
    super()
    this._uploading = false
    this._progress = null
    this._error = ''
    this._padSetName = ''
    this._fileName = ''
    this._destinations = []
    this._destination = null
  }

  override connectedCallback(): void {
    super.connectedCallback()
    void this._loadDestinations()
  }

  async _loadDestinations(): Promise<void> {
    // (read together, so the choice is never shown without where it starts)
    const [destinations, spaces] = await Promise.all([listPadDestinations(), listSpaces()])
    this._destinations = destinations
    // (the default space, as a new setlist and an import start there)
    const preferred = defaultSpaceOf(spaces)?.id
    this._destination = this._destinations.some(each => each.spaceId === preferred)
      ? (preferred as string)
      : (this._destinations[0]?.spaceId ?? null)
  }

  _handleFileChange(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0] || null
    this._selectedFile = file
    if (file) {
      this._fileName = file.name
      if (!this._padSetName || this._padSetName === 'New Pad Set') {
        this._padSetName = derivePadSetName(file.name)
      }
    } else {
      this._fileName = ''
    }
  }

  _handleNameInput(event: Event): void {
    const input = event.target as HTMLInputElement
    const raw = input.value
    const sanitized = raw.replace(/[^a-zA-Z0-9\s-]+/g, '')
    if (sanitized !== raw) {
      /* v8 ignore next -- a text field always has a cursor position; null is for other inputs */
      const pos = (input.selectionStart ?? 0) - (raw.length - sanitized.length)
      input.value = sanitized
      input.setSelectionRange(Math.max(0, pos), Math.max(0, pos))
    }
    this._padSetName = sanitized
  }

  async _handleUpload(event: Event): Promise<void> {
    event.preventDefault()
    this._error = ''

    if (!this._selectedFile) {
      this._error = t('pads-select-zip')
      return
    }

    this._uploading = true
    try {
      await uploadPadSet(
        this._selectedFile,
        this._padSetName,
        (done, total) => {
          this._progress = { done, total }
        },
        this._destination
      )
      this._selectedFile = null
      this._padSetName = ''
      this._fileName = ''
      if (this._fileInput.value) this._fileInput.value.value = ''
      this.dispatchEvent(new PadSetUploadedEvent())
    } catch (error) {
      console.error('[PadSetUpload] Upload failed:', error)
      /* v8 ignore next -- only for an error with no message, which the upload does not throw */
      this._error = whatToSay(error, t('pads-upload-failed'))
    } finally {
      this._uploading = false
      this._progress = null
    }
  }

  override render() {
    return html`
      <form @submit=${this._handleUpload}>
        <div>
          <label for="padset-name">${t('padup-name')}</label>
          <input
            id="padset-name"
            class="field"
            type="text"
            .value=${this._padSetName}
            @input=${this._handleNameInput}
            placeholder=${t('padup-name-example')}
          />
        </div>

        ${
          this._destinations.length > 1
            ? html`<div>
                <label for="padset-destination">${t('padup-save-to')}</label>
                <select
                  id="padset-destination"
                  class="field"
                  ?disabled=${this._uploading}
                  @change=${(event: Event) => {
                    this._destination = (event.target as HTMLSelectElement).value
                  }}
                >
                  ${this._destinations.map(
                    each => html`<option
                      value=${each.spaceId}
                      .selected=${each.spaceId === this._destination}
                    >
                      ${each.team ? t('import-space-team', { space: each.name }) : each.name}
                    </option>`
                  )}
                </select>
                ${
                  this._destinations.find(each => each.spaceId === this._destination)?.team
                    ? html`<div class="meta">${t('padup-team')}</div>`
                    : nothing
                }
              </div>`
            : nothing
        }

        <div>
          <label for="padset-file-input">${t('padup-file')}</label>
          <input
            id="padset-file-input"
            ${ref(this._fileInput)}
            class="field"
            type="file"
            accept=".zip"
            @change=${this._handleFileChange}
            ?disabled=${this._uploading}
          />
          ${this._fileName ? html`<div class="meta">${t('padup-selected', { name: this._fileName })}</div>` : ''}
        </div>

        ${this._error ? html`<div class="status-message error">${this._error}</div>` : ''}

        ${
          this._uploading
            ? html`<progress
              aria-label=${t('padup-uploading-label')}
              max=${this._progress?.total ?? 1}
              value=${ifDefined(this._progress?.done)}
            ></progress>`
            : ''
        }

        <div class="actions">
          <button
            type="submit"
            class="btn primary"
            ?disabled=${this._uploading || !this._selectedFile}
          >
            ${this._uploading ? t('padup-uploading') : t('padup-upload')}
          </button>
        </div>
      </form>
    `
  }
}

customElements.define('pad-set-upload', PadSetUpload)

declare global {
  interface HTMLElementTagNameMap {
    'pad-set-upload': PadSetUpload
  }
}
