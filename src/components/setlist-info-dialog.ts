import { css, html, LitElement } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { Person, Setlist } from '../js/data-types.ts'
import { leaderName } from '../js/leaders.ts'
import { t } from '../js/text.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import './icon.ts'
import type { SetlistDetails, SetlistDetailsSaveEvent } from './setlist-details-form.ts'
import './setlist-details-form.ts'
import { setlistTitle } from '../js/utils/date-utils.ts'
import { buttonStyles } from './shared-styles.ts'
import './setlist-info.ts'

/** The setlist's details were edited and saved: changes is the form's details */
export class SetlistInfoSaveEvent extends Event {
  static readonly type = 'setlist-info-dialog:save'
  readonly setlistId: string
  readonly changes: SetlistDetails
  constructor(setlistId: string, changes: SetlistDetails) {
    super(SetlistInfoSaveEvent.type, { bubbles: true, composed: true })
    this.setlistId = setlistId
    this.changes = changes
  }
}

/** Move was pressed, with the space chosen: the page asks, then moves the setlist there */
export class SetlistInfoMoveEvent extends Event {
  static readonly type = 'setlist-info-dialog:move'
  readonly setlistId: string
  readonly spaceId: string
  constructor(setlistId: string, spaceId: string) {
    super(SetlistInfoMoveEvent.type, { bubbles: true, composed: true })
    this.setlistId = setlistId
    this.spaceId = spaceId
  }
}

/** Delete was pressed on a setlist that can be deleted: the page asks, then deletes */
export class SetlistInfoDeleteEvent extends Event {
  static readonly type = 'setlist-info-dialog:delete'
  readonly setlistId: string
  constructor(setlistId: string) {
    super(SetlistInfoDeleteEvent.type, { bubbles: true, composed: true })
    this.setlistId = setlistId
  }
}

/**
 * SetlistInfoDialog Component
 *
 * Modal dialog showing a setlist's details, with its date and name as the
 * heading. The pencil button in the header switches to an edit form; nothing
 * changes until Save. Cancel, or closing the dialog, discards the edits.
 *
 * The dialog doesn't save anything itself: it fires details-save, and the page
 * saves the setlist and calls show() with the updated one.
 *
 * Usage:
 *   <setlist-info-dialog id="setlist-info-dialog"></setlist-info-dialog>
 *   dialog.show(setlist)
 *
 * Events:
 * @fires SetlistInfoSaveEvent - setlistId, and changes: {date, time, type, name, leaderId, newLeader, leaderName}
 * @fires SetlistInfoDeleteEvent - setlistId; only offered, while editing, unless `deleteBlocked`
 *   says why not
 * @fires SetlistInfoMoveEvent - setlistId and spaceId; offered, while editing, when there is a
 *   space (`moveTargets`) to move it to, to put right a setlist added to the wrong space
 */
export class SetlistInfoDialog extends LitElement {
  static override properties = {
    /** The space's people: who can be chosen as leader when editing, and who leads the setlist shown */
    people: { attribute: false },
    /** The person using the app (marked in the menu), and whether to ask which of the people they are */
    meId: { attribute: false },
    askWho: { type: Boolean },
    allowOtherLeader: { type: Boolean },
    /** A setlist received by link: no editing or deleting */
    readonly: { type: Boolean },
    /** Why it cannot be changed here, when it cannot: said under what the setlist is */
    readonlyReason: { attribute: false },
    /** Asked when the pencil is pressed, if given: editing starts only if it says so */
    beforeEdit: { attribute: false },
    /** Why this setlist cannot be deleted (or moved, which deletes it from here), if it cannot */
    deleteBlocked: { attribute: false },
    /** The other spaces on this device the setlist could be moved to */
    moveTargets: { attribute: false },
    _setlist: { state: true },
    _editing: { state: true },
  }

  static override styles = [
    buttonStyles,
    css`
      .delete-setlist {
        margin: 1.5rem 1rem 1rem;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
      }

      .delete-setlist select {
        font: inherit;
        padding: 0.5rem;
      }

      .delete-setlist p {
        margin: 0;
        font-size: var(--font-ui-small);
        opacity: 0.7;
      }
    `,
  ]

  declare people: Person[]
  declare meId: string | null
  declare askWho: boolean
  declare allowOtherLeader: boolean
  declare readonly: boolean
  declare readonlyReason: string
  declare beforeEdit: (() => Promise<boolean>) | null
  declare deleteBlocked: string | null
  declare moveTargets: { id: string; name: string }[]
  declare _setlist: Setlist | null
  declare _editing: boolean

  _modalRef: Ref<AppModal>

  constructor() {
    super()
    this._modalRef = createRef()
    this.people = []
    this.meId = null
    this.askWho = false
    this.allowOtherLeader = true
    this.readonly = false
    this.readonlyReason = ''
    this.beforeEdit = null
    this.deleteBlocked = null
    this.moveTargets = []
    this._setlist = null
    this._editing = false
  }

  /** Show a setlist's details (read-only until the pencil is pressed) */
  async show(setlist: Setlist): Promise<void> {
    this._setlist = setlist
    this._editing = false
    await this.updateComplete
    this._modal()?.show()
  }

  /** Open straight into editing */
  async edit(setlist: Setlist): Promise<void> {
    await this.show(setlist)
    this._editing = true
  }

  async _startEditing(): Promise<void> {
    if (this.beforeEdit && !(await this.beforeEdit())) return
    this._editing = true
  }

  close(): void {
    this._modal()?.close()
  }

  _modal(): AppModal | undefined {
    return this._modalRef.value
  }

  _save(event: SetlistDetailsSaveEvent): void {
    // Re-dispatch from the dialog rather than letting the form's save escape
    event.stopPropagation()
    if (this._setlist) {
      this.dispatchEvent(new SetlistInfoSaveEvent(this._setlist.id, event.details))
    }
  }

  _deletable(): boolean {
    return Boolean(this._setlist && !this.deleteBlocked)
  }

  _delete(): void {
    if (this._setlist && this._deletable()) {
      this.dispatchEvent(new SetlistInfoDeleteEvent(this._setlist.id))
    }
  }

  _move(): void {
    const select = this.renderRoot.querySelector<HTMLSelectElement>('#move-setlist-space')
    if (this._setlist && this._deletable() && select?.value) {
      this.dispatchEvent(new SetlistInfoMoveEvent(this._setlist.id, select.value))
    }
  }

  _cancel(event: Event): void {
    event.stopPropagation()
    this._editing = false
  }

  override render() {
    const heading = this._setlist ? setlistTitle(this._setlist, 'long') : t('setlist-info-heading')
    return html`
      <app-modal
        ${ref(this._modalRef)}
        size="fullscreen"
        heading=${this._editing ? t('setlist-info-edit', { title: heading }) : heading}
        @app-modal:close=${() => {
          this._editing = false
        }}
      >
        ${
          this._editing || this.readonly
            ? ''
            : html`
              <button
                slot="header-actions"
                class="edit-button"
                aria-label=${t('setlist-info-edit-label')}
                @click=${this._startEditing}
              >
                <app-icon name="edit"></app-icon>
              </button>
            `
        }
        ${
          this._editing
            ? html`
              <setlist-details-form
                .setlist=${this._setlist}
                .people=${this.people}
                .meId=${this.meId}
                .askWho=${this.askWho}
                .allowOtherLeader=${this.allowOtherLeader}
                submit-label=${t('action-save')}
                @setlist-details-form:save=${this._save}
                @setlist-details-form:cancel=${this._cancel}
              ></setlist-details-form>
              ${
                this._deletable() && this.moveTargets.length > 0
                  ? html`
                    <div class="delete-setlist">
                      <label for="move-setlist-space">${t('setlist-info-wrong-space')}</label>
                      <select id="move-setlist-space">
                        ${this.moveTargets.map(
                          space => html`<option value=${space.id}>${space.name}</option>`
                        )}
                      </select>
                      <button class="btn" @click=${this._move}>${t('setlist-info-move')}</button>
                    </div>
                  `
                  : ''
              }
              <div class="delete-setlist">
                ${
                  this._deletable()
                    ? html`<button class="btn danger" @click=${this._delete}>${t('setlist-info-delete')}</button>`
                    : html`<p>${this.deleteBlocked}</p>`
                }
              </div>
            `
            : html`
              <setlist-info
                .setlist=${this._setlist}
                .leader=${leaderName(this.people, this._setlist?.leaderId, this._setlist?.leaderName)}
              ></setlist-info>
              ${this.readonlyReason ? html`<p class="readonly-reason">${this.readonlyReason}</p>` : ''}
            `
        }
      </app-modal>
    `
  }
}

customElements.define('setlist-info-dialog', SetlistInfoDialog)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-info-dialog': SetlistInfoDialog
  }
}

declare global {
  interface GlobalEventHandlersEventMap {
    [SetlistInfoSaveEvent.type]: SetlistInfoSaveEvent
    [SetlistInfoDeleteEvent.type]: SetlistInfoDeleteEvent
    [SetlistInfoMoveEvent.type]: SetlistInfoMoveEvent
  }
}
