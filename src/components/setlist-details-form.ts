import type { PropertyValues } from 'lit'
import { css, html, LitElement } from 'lit'
import { live } from 'lit/directives/live.js'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { Person, Setlist } from '../js/data-types.ts'
import { determineSetlistType, SETLIST_TYPES } from '../js/setlist/new-setlist.ts'
import { NEW_PERSON, resolvePerson } from '../js/spaces/leaders.ts'
import { t } from '../js/text.ts'

/** What the form collects (and a setlist keeps) */
export interface SetlistDetails {
  date: string
  time: string
  type: string
  name: string
  /** The chosen person's id; empty for no leader */
  leaderId: string
  /** A leader typed in with "Other…": a person to find or make (see settleLeader in people.ts) */
  newLeader?: string
  /** The setlist's leader in words (`Setlist.leaderName`), when that choice is kept: `leaderId` is empty then */
  leaderName?: string
}

/** One leader to choose: the select's value for them, and who they are */
export interface LeaderChoice {
  value: string
  person: Person
}

/** The form was submitted; details is {date, time, type, name, leaderId, newLeader, leaderName} */
export class SetlistDetailsSaveEvent extends Event {
  static readonly type = 'setlist-details-form:save'
  readonly details: SetlistDetails
  constructor(details: SetlistDetails) {
    super(SetlistDetailsSaveEvent.type, { bubbles: true, composed: true })
    this.details = details
  }
}

/** The person said which of the people they are: a person's id, or NEW_PERSON for none of them */
export class SetlistDetailsIdentifyEvent extends Event {
  static readonly type = 'setlist-details-form:identify'
  readonly personId: string
  constructor(personId: string) {
    super(SetlistDetailsIdentifyEvent.type, { bubbles: true, composed: true })
    this.personId = personId
  }
}

/** Cancel was pressed */
export class SetlistDetailsCancelEvent extends Event {
  static readonly type = 'setlist-details-form:cancel'
  constructor() {
    super(SetlistDetailsCancelEvent.type, { bubbles: true, composed: true })
  }
}

const SETLIST_TYPE_NAMES = Object.values(SETLIST_TYPES)

const NO_LEADER = ''
const OTHER_LEADER = 'other'
/** The leader the setlist names in words, who is not one of the people */
const NAMED_LEADER = 'named'

/**
 * The leader choices for a setlist: the space's people, with its leader selected. A leader
 * who is not one of the people (not synced here yet) shows as no leader, unless the setlist names
 * them in words: `named` is that name, a choice of its own.
 */
export function leaderChoices(
  setlist: { leaderId?: string | null; leaderName?: string | null } = {},
  people: Person[] = []
): { options: LeaderChoice[]; named: string; selected: string } {
  const options: LeaderChoice[] = people
    .filter(person => person.leaderEligible !== false || person.id === setlist.leaderId)
    .map(person => ({ value: person.id, person }))
  const leader = resolvePerson(people, setlist.leaderId)
  const named = leader ? '' : (setlist.leaderName?.trim() ?? '')
  return { options, named, selected: leader?.id ?? (named ? NAMED_LEADER : NO_LEADER) }
}

/**
 * SetlistDetailsForm Component
 *
 * The form for a setlist's details: date, time, type, name and leader. Used
 * both to create a setlist and to edit one, so the two can't drift apart.
 *
 * Properties:
 * @property {Object} setlist - Initial values ({date, time, type, name, leaderId, leaderName})
 * @property {Array} people - Who can be chosen as leader (see people.ts)
 * @property {string} submitLabel - Label for the submit button
 * @property {boolean} hideActions - Leave out the Cancel and submit buttons: the page has its own,
 *   and calls submit() to save
 * @property {boolean} autoType - Guess the type from the date and name as they
 *   change (for new setlists)
 *
 * Events:
 * @fires SetlistDetailsSaveEvent - details: {date, time, type, name, leaderId, newLeader, leaderName}. The
 *   leader is a person's id, or empty; for a leader typed in with "Other…" it is empty and `newLeader`
 *   is the name typed, and for the one the setlist names in words it is empty and `leaderName` is that name.
 * @fires SetlistDetailsCancelEvent - Cancel was pressed
 */
export class SetlistDetailsForm extends LitElement {
  static override properties = {
    setlist: { attribute: false },
    submitLabel: { type: String, attribute: 'submit-label' },
    hideActions: { type: Boolean, attribute: 'hide-actions' },
    autoType: { type: Boolean, attribute: 'auto-type' },
    people: { attribute: false },
    meId: { attribute: false },
    askWho: { type: Boolean },
    allowOtherLeader: { type: Boolean },
    _otherLeader: { state: true },
  }

  declare setlist: Partial<Setlist>
  declare submitLabel: string
  declare hideActions: boolean
  declare autoType: boolean
  declare people: Person[]
  /** The person using the app, marked "(you)" in the menu */
  declare meId: string | null
  /** The person using the app is not known: ask which of the people they are */
  declare askWho: boolean
  declare allowOtherLeader: boolean
  declare _otherLeader: boolean

  _dateField: Ref<HTMLInputElement>
  _nameField: Ref<HTMLInputElement>
  _typeField: Ref<HTMLSelectElement>
  _leaderField: Ref<HTMLSelectElement>
  _leaders: ReturnType<typeof leaderChoices>

  static override styles = css`
    :host {
      display: block;
    }

    .when {
      display: flex;
      flex-wrap: wrap;
      gap: 0 0.75rem;
    }

    .when .form-field {
      flex: 1 1 8rem;
      min-width: 0;
    }

    .when .form-field:first-child {
      flex: 2 1 9.5rem;
    }

    .form-field {
      margin-bottom: clamp(0.5rem, 1.5dvh, 1.5rem);
    }

    label {
      display: block;
      margin-bottom: 0.25rem;
      color: var(--text-color);
      font-weight: 600;
      font-size: var(--font-ui);
    }

    input,
    select {
      box-sizing: border-box;
      min-width: 0;
      width: 100%;
      max-width: 100%;
      padding: 0.625rem 0.75rem;
      border: 2px solid var(--border-light, #e0e0e0);
      border-radius: 6px;
      font-size: var(--font-ui);
      font-family: inherit;
      background-color: var(--bg-tertiary, white);
      color: var(--text-color);
      transition: border-color 0.2s ease;
    }

    /* Safari's native date/time controls otherwise keep their intrinsic width. */
    input[type='date'],
    input[type='time'] {
      appearance: none;
      padding-inline: 0.375rem;
    }


    input:focus,
    select:focus {
      outline: none;
      border-color: var(--button-bg);
    }

    .other-leader {
      margin-top: 0.5rem;
    }

    input::placeholder {
      color: var(--text-secondary, #5f6b6d);
    }

    .actions {
      display: flex;
      gap: 1rem;
      margin-top: 0.75rem;
      flex-wrap: wrap;
      justify-content: flex-end;
    }

    button {
      padding: 0.75rem clamp(0.75rem, 3vw, 1.5rem);
      border: none;
      border-radius: 6px;
      font-size: var(--font-ui-small);
      font-weight: 600;
      cursor: pointer;
      min-width: 100px;
    }

    .cancel {
      background-color: var(--bg-tertiary, #ecf0f1);
      color: var(--text-color);
    }

    .submit {
      background-color: var(--button-bg, #2477ad);
      color: var(--button-text, white);
    }
  `

  constructor() {
    super()
    this._dateField = createRef()
    this._nameField = createRef()
    this._typeField = createRef()
    this._leaderField = createRef()
    this.setlist = {}
    this.submitLabel = t('action-save')
    this.autoType = false
    this.people = []
    this.meId = null
    this.askWho = false
    this._otherLeader = false
    this.allowOtherLeader = true
    this._leaders = leaderChoices()
  }

  _guessType(): void {
    if (!this.autoType) return
    const date = this._dateField.value?.value
    const typeField = this._typeField.value
    if (date && typeField) {
      typeField.value = determineSetlistType(date, this._nameField.value?.value)
    }
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('setlist') || changed.has('people')) {
      this._leaders = leaderChoices(this.setlist, this.people)
      this._otherLeader = false
    }
  }

  override updated(changed: PropertyValues<this>): void {
    // Set selects after render (a .value binding runs before their options
    // exist), and only for a new setlist, so the user's choices aren't undone
    if (changed.has('setlist') || changed.has('people')) {
      const typeField = this._typeField.value
      const leaderField = this._leaderField.value
      if (typeField) typeField.value = this.setlist.type || SETLIST_TYPE_NAMES[0]
      if (leaderField) leaderField.value = this._leaders.selected
    }
  }

  /** The person says which of the people they are: the page records it and gives the form the people again */
  _identify(event: Event): void {
    const select = event.target as HTMLSelectElement
    if (select.value) this.dispatchEvent(new SetlistDetailsIdentifyEvent(select.value))
  }

  _leaderChanged(event: Event): void {
    this._otherLeader = (event.target as HTMLSelectElement).value === OTHER_LEADER
  }

  /** The chosen leader: a person's id, the name typed in with "Other…", or the name the setlist has in words */
  _leader(data: FormData): Pick<SetlistDetails, 'leaderId' | 'newLeader' | 'leaderName'> {
    const value = data.get('leader')
    if (value === NAMED_LEADER) return { leaderId: '', leaderName: this._leaders.named }
    if (value === OTHER_LEADER) {
      // (a typed-in name, when "Other…" is chosen; the field is there then)
      return { leaderId: '', newLeader: (data.get('leaderOther') as string).trim() }
    }
    return { leaderId: (value as string) || '' }
  }

  /** Save, as the submit button does: the browser checks the fields first, and says what is wrong */
  submit(): void {
    this.shadowRoot?.querySelector('form')?.requestSubmit()
  }

  /** What the form says now, checked or not: for a page that is left and come back to */
  get details(): SetlistDetails | null {
    const form = this.shadowRoot?.querySelector('form')
    return form ? this._read(form) : null
  }

  _read(form: HTMLFormElement): SetlistDetails {
    const data = new FormData(form)
    // (every field of the form is text)
    const field = (name: string) => data.get(name) as string
    return {
      date: field('date'),
      time: field('time'),
      type: field('type'),
      name: field('name').trim(),
      ...this._leader(data),
    }
  }

  _submit(event: Event): void {
    event.preventDefault()
    this.dispatchEvent(new SetlistDetailsSaveEvent(this._read(event.target as HTMLFormElement)))
  }

  _cancel(): void {
    this.dispatchEvent(new SetlistDetailsCancelEvent())
  }

  override render() {
    const s: Partial<Setlist> = this.setlist
    const types =
      !s.type || SETLIST_TYPE_NAMES.includes(s.type)
        ? SETLIST_TYPE_NAMES
        : [...SETLIST_TYPE_NAMES, s.type]
    return html`
      <form @submit=${this._submit}>
        <div class="when">
          <div class="form-field">
            <label for="date">${t('details-date')}</label>
            <input
              type="date"
              id="date"
              ${ref(this._dateField)}
              name="date"
              .value=${live(s.date || '')}
              @change=${this._guessType}
              required
            />
          </div>
          <div class="form-field">
            <label for="time">${t('details-time')}</label>
            <input type="time" id="time" name="time" .value=${live(s.time || '10:30')} required />
          </div>
        </div>
        <div class="form-field">
          <label for="type">${t('details-type')}</label>
          <select id="type" name="type" required ${ref(this._typeField)}>
            ${types.map(type => html`<option value=${type}>${type}</option>`)}
          </select>
        </div>
        <div class="form-field">
          <label for="name">${t('details-name')}</label>
          <input
            type="text"
            id="name"
            ${ref(this._nameField)}
            name="name"
            .value=${live(s.name || '')}
            @input=${this._guessType}
            placeholder=${t('details-name-example')}
          />
        </div>
        <div class="form-field">
          <label for="leader">${t('details-leader')}</label>
          <select id="leader" name="leader" ${ref(this._leaderField)} @change=${this._leaderChanged}>
            <option value="">${t('details-no-leader')}</option>
            ${this._leaders.named ? html`<option value=${NAMED_LEADER}>${t('details-leader-named', { name: this._leaders.named })}</option>` : ''}
            ${this._leaders.options.map(
              o =>
                html`<option value=${o.value}>${o.person.id === this.meId ? t('details-leader-you', { name: o.person.name }) : o.person.name}</option>`
            )}
            ${this.allowOtherLeader ? html`<option value=${OTHER_LEADER}>${t('details-leader-other')}</option>` : ''}
          </select>
          ${
            this._otherLeader
              ? html`
                <input
                  type="text"
                  id="leader-other"
                  name="leaderOther"
                  class="other-leader"
                  aria-label=${t('details-leader-name')}
                  placeholder=${t('details-leader-name')}
                  required
                />
              `
              : ''
          }
          ${
            this.askWho
              ? html`
                <label for="who" class="who">${t('details-who')}</label>
                <select id="who" @change=${this._identify}>
                  <option value="">${t('details-who-unsure')}</option>
                  ${this._leaders.options.map(o => html`<option value=${o.value}>${o.person.name}</option>`)}
                  <option value=${NEW_PERSON}>${t('details-who-new')}</option>
                </select>
              `
              : ''
          }
        </div>
        ${
          this.hideActions
            ? ''
            : html`<div class="actions">
              <button type="button" class="cancel" @click=${this._cancel}>${t('action-cancel')}</button>
              <button type="submit" class="submit">${this.submitLabel}</button>
            </div>`
        }
      </form>
    `
  }
}

customElements.define('setlist-details-form', SetlistDetailsForm)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-details-form': SetlistDetailsForm
  }
}

declare global {
  interface GlobalEventHandlersEventMap {
    [SetlistDetailsSaveEvent.type]: SetlistDetailsSaveEvent
    [SetlistDetailsCancelEvent.type]: SetlistDetailsCancelEvent
    [SetlistDetailsIdentifyEvent.type]: SetlistDetailsIdentifyEvent
  }
}
