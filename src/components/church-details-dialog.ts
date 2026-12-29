import { css, html, LitElement } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { ChurchDetails, ChurchInfo } from '../js/spaces/church-client.ts'
import { t } from '../js/text.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { churchFieldStyles, churchFields, readChurchDetails } from './church-fields.ts'
import { buttonStyles } from './shared-styles.ts'

/** An admin saved the church's details */
export class ChurchDetailsEvent extends Event {
  static readonly type = 'church-details:save'
  readonly details: ChurchDetails
  constructor(details: ChurchDetails) {
    super(ChurchDetailsEvent.type, { bubbles: true, composed: true })
    this.details = details
  }
}

/** The church's name, place and CCLI number, for an admin to change: not a common thing to do, so a dialog of its own */
export class ChurchDetailsDialog extends LitElement {
  static override properties = {
    church: { attribute: false },
    locked: { type: Boolean },
  }
  declare church: ChurchInfo | undefined
  declare locked: boolean
  _modal: Ref<AppModal> = createRef()

  static override styles = [
    buttonStyles,
    churchFieldStyles,
    css`
      .btn { min-height: 2.75rem; }
    `,
  ]

  constructor() {
    super()
    this.church = undefined
    this.locked = false
  }

  open() {
    this._modal.value?.show()
  }

  close() {
    this._modal.value?.close()
  }

  _save(event: Event) {
    event.preventDefault()
    this.dispatchEvent(
      new ChurchDetailsEvent(readChurchDetails(event.currentTarget as HTMLFormElement, this.church))
    )
  }

  override render() {
    return html`<app-modal ${ref(this._modal)} size="medium" heading=${t('church-page-details-heading')}>
      <form class="church-form" @submit=${this._save}>${churchFields(this.church)}<button class="btn primary" ?disabled=${this.locked}>${t('church-console-save')}</button></form>
    </app-modal>`
  }
}
customElements.define('church-details-dialog', ChurchDetailsDialog)

declare global {
  interface HTMLElementTagNameMap {
    'church-details-dialog': ChurchDetailsDialog
  }
}
