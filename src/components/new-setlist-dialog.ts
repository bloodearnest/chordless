import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { Person, Setlist } from '../js/data-types.ts'
import type { ChordlessDB } from '../js/db.ts'
import { createSetlist, determineSetlistType, getNextSunday } from '../js/setlist/new-setlist.ts'
import { getSignedInUser, getSpacePeople, identifyMe, settleLeader } from '../js/spaces/people.ts'
import { t } from '../js/text.ts'
import { toLocalDateString } from '../js/utils/date-utils.ts'
import type { AppModal } from './app-modal.ts'
import type {
  SetlistDetailsIdentifyEvent,
  SetlistDetailsSaveEvent,
} from './setlist-details-form.ts'
import './app-modal.ts'
import './setlist-details-form.ts'

/** The person said what the new setlist is: it is not saved yet */
export class NewSetlistEvent extends Event {
  static readonly type = 'new-setlist-dialog:create'
  readonly setlist: Setlist
  constructor(setlist: Setlist) {
    super(NewSetlistEvent.type, { bubbles: true, composed: true })
    this.setlist = setlist
  }
}

/**
 * Asks what a new setlist is: it starts as next Sunday morning's, led by the person. Whoever opened it saves it, with what goes in it.
 *
 * Usage:
 *   <new-setlist-dialog .db=${db} .allowOtherLeader=${true} submit-label="Create" @new-setlist-dialog:create=${...}></new-setlist-dialog>
 *   dialog.open()
 *
 * @fires NewSetlistEvent
 */
export class NewSetlistDialog extends LitElement {
  static override properties = {
    db: { attribute: false },
    allowOtherLeader: { attribute: false },
    submitLabel: { attribute: 'submit-label' },
    _details: { state: true },
    _people: { state: true },
    _meId: { state: true },
    _askWho: { state: true },
  }

  /* (the whole form, its buttons too, is on the smallest phone there is: 375 x 667, in Safari as well, whose fields are taller) */
  static override styles = css`
    app-modal::part(body) {
      padding-block: 0.75rem;
    }
  `

  declare db: ChordlessDB | null
  /** Whether a name in words can lead it: not in a church's team, which its worship leaders lead */
  declare allowOtherLeader: boolean
  declare submitLabel: string
  declare _details: Partial<Setlist> | null
  declare _people: Person[]
  declare _meId: string | null
  declare _askWho: boolean

  #modal: Ref<AppModal> = createRef()

  constructor() {
    super()
    this.db = null
    this.allowOtherLeader = true
    this.submitLabel = ''
    this._details = null
    this._people = []
    this._meId = null
    this._askWho = false
  }

  async #readPeople(): Promise<string | null> {
    const { people, me, askWho } = await getSpacePeople(this.db as ChordlessDB)
    this._people = people
    this._meId = me?.id ?? null
    this._askWho = askWho
    return this._meId
  }

  async open(): Promise<void> {
    const leaderId = (await this.#readPeople()) ?? ''
    const date = toLocalDateString(getNextSunday())
    this._details = {
      date,
      time: '10:30',
      type: determineSetlistType(date, ''),
      name: '',
      leaderId,
    }
    await this.updateComplete
    this.#modal.value?.show()
  }

  close(): void {
    this.#modal.value?.close()
  }

  /** The person said which of the people they are: it is kept, and they become the leader if none is chosen */
  async #identify(event: SetlistDetailsIdentifyEvent): Promise<void> {
    event.stopPropagation()
    await identifyMe(this.db as ChordlessDB, event.personId)
    const me = await this.#readPeople()
    if (me && !this._details?.leaderId) this._details = { ...this._details, leaderId: me }
  }

  async #create(event: SetlistDetailsSaveEvent): Promise<void> {
    event.stopPropagation()
    const setlist = createSetlist({
      ...(await settleLeader(this.db as ChordlessDB, event.details)),
      createdBy: (await getSignedInUser())?.email,
    })
    this.close()
    this.dispatchEvent(new NewSetlistEvent(setlist))
  }

  override render() {
    return html`<app-modal ${ref(this.#modal)} heading=${t('setlist-create-heading')}>
      ${
        this._details
          ? html`<setlist-details-form
              .setlist=${this._details}
              .people=${this._people}
              .meId=${this._meId}
              .askWho=${this._askWho}
              .allowOtherLeader=${this.allowOtherLeader}
              submit-label=${this.submitLabel}
              auto-type
              @setlist-details-form:identify=${this.#identify}
              @setlist-details-form:save=${this.#create}
              @setlist-details-form:cancel=${this.close}
            ></setlist-details-form>`
          : nothing
      }
    </app-modal>`
  }
}
customElements.define('new-setlist-dialog', NewSetlistDialog)

declare global {
  interface HTMLElementTagNameMap {
    'new-setlist-dialog': NewSetlistDialog
  }
}
