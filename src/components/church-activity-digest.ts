import { css, html, LitElement, nothing } from 'lit'
import { churchActivity } from '../js/spaces/church-activity.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage } from '../js/utils/errors.ts'
import { panelStyles } from './shared-styles.ts'

/**
 * An admin's choice of the daily email of what changed in the church's library (docs/LIBRARY_HISTORY.md, slice 4). It is there for an admin
 * and for nobody else, off until they turn it on, and the Worker is what says whether it is theirs to turn on; it needs a connection.
 *
 * Usage:
 *   <church-activity-digest .churchId=${church.id} ?admin=${admin} ?locked=${offline}></church-activity-digest>
 */
export class ChurchActivityDigest extends LitElement {
  static override properties = {
    churchId: { attribute: false },
    admin: { type: Boolean },
    locked: { type: Boolean },
    _enabled: { state: true },
    _known: { state: true },
    _busy: { state: true },
  }

  declare churchId: string
  /** Whether the person is an admin: nothing is shown or asked for anyone else */
  declare admin: boolean
  /** The page cannot reach the server: the choice is shown and cannot be changed */
  declare locked: boolean
  declare _enabled: boolean
  declare _known: boolean
  declare _busy: boolean

  constructor() {
    super()
    this.churchId = ''
    this.admin = false
    this.locked = false
    this._enabled = false
    this._known = false
    this._busy = false
  }

  static override styles = [
    panelStyles,
    css`
      :host {
        display: block;
      }
      label {
        display: flex;
        gap: 0.6rem;
        align-items: center;
        min-height: 44px;
        font-weight: 600;
      }
      input {
        width: 1.25rem;
        height: 1.25rem;
      }
    `,
  ]

  override willUpdate(changed: Map<string, unknown>): void {
    if ((changed.has('churchId') || changed.has('admin')) && this.admin && this.churchId)
      void this._load()
  }

  async _load(): Promise<void> {
    try {
      this._enabled = (await churchActivity.digest(this.churchId)).enabled
      this._known = true
    } catch {
      // (the choice is not shown where it cannot be had; the church page says what is wrong itself)
      this._known = false
    }
  }

  async _change(event: Event): Promise<void> {
    const box = event.target as HTMLInputElement
    this._busy = true
    try {
      this._enabled = (await churchActivity.setDigest(this.churchId, box.checked)).enabled
    } catch (error) {
      box.checked = this._enabled
      toast(t('toast-activity-digest-failed'), { kind: 'error', details: errorMessage(error) })
    } finally {
      this._busy = false
    }
  }

  override render() {
    if (!this.admin || !this._known) return nothing
    return html`<section class="panel">
      <label>
        <input type="checkbox" .checked=${this._enabled} ?disabled=${this.locked || this._busy} @change=${(event: Event) => this._change(event)} />
        ${t('activity-digest-label')}
      </label>
      <p>${t('activity-digest-hint')}</p>
    </section>`
  }
}

customElements.define('church-activity-digest', ChurchActivityDigest)

declare global {
  interface HTMLElementTagNameMap {
    'church-activity-digest': ChurchActivityDigest
  }
}
