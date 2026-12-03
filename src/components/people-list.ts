import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { Person, Space } from '../js/data-types.ts'
import { openSpace } from '../js/db.ts'
import { isLive, leaderCounts, resolvePerson } from '../js/leaders.ts'
import { chosenMeId, getSignedInUser } from '../js/people.ts'
import {
  filterRows,
  type PersonRow,
  personRows,
  type SortKey,
  sortRows,
} from '../js/person-rows.ts'
import { t } from '../js/text.ts'
import { whatToSay } from '../js/utils/errors.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { buttonStyles, panelStyles } from './shared-styles.ts'
import './space-people.ts'

/** How many people there have to be before there is a search box */
const SEARCH_FROM = 8

/**
 * A Personal space's people, as one list (docs/ACCOUNT.md, "People: one list"): the people who lead its setlists. One table that
 * can be sorted, with a search box once it is long; it stacks on a phone. **Edit** opens one person: their name and addresses
 * (the space's `people`).
 */
export class PeopleList extends LitElement {
  static override properties = {
    space: { attribute: false },
    _people: { state: true },
    _counts: { state: true },
    _meId: { state: true },
    _loaded: { state: true },
    _query: { state: true },
    _sort: { state: true },
    _descending: { state: true },
    _editing: { state: true },
    _busy: { state: true },
    _error: { state: true },
  }

  /** The space */
  declare space: Space | null
  declare _people: Person[]
  declare _counts: Map<string, number>
  declare _meId: string | null
  declare _loaded: boolean
  declare _query: string
  declare _sort: SortKey
  declare _descending: boolean
  /** The row being edited, by its key */
  declare _editing: string | null
  declare _busy: boolean
  declare _error: string

  _editor: Ref<AppModal> = createRef()
  /** Now (a test gives its own) */
  now: () => Date = () => new Date()

  static override styles = [
    panelStyles,
    buttonStyles,
    css`
      :host { display: block; font-size: var(--font-ui-small); }
      h3 { font-size: var(--font-ui); }
      .head { display: flex; gap: 0.5rem; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-bottom: 0.4rem; }
      .head h3 { margin: 0; }
      .head input[type='search'] { font: inherit; padding: 0.2rem 0.5rem; min-width: 10rem; }
      .btn { padding: 0.15rem 0.6rem; font-size: var(--font-ui-small); min-height: 0; }
      table { width: 100%; border-collapse: collapse; }
      th, td { text-align: left; padding: 0.25rem 0.4rem; vertical-align: top; }
      thead th { font-size: var(--font-ui-small); border-bottom: 1px solid var(--border-color, #d5dbdb); }
      th button { all: unset; cursor: pointer; font-weight: 600; }
      th button:focus-visible { outline: 2px solid var(--focus-ring, #3498db); }
      tbody tr { border-bottom: 1px solid var(--border-color, #eee); }
      .name { font-weight: 600; overflow-wrap: anywhere; }
      .emails { list-style: none; margin: 0; padding: 0; font-size: 0.7rem; opacity: 0.7; overflow-wrap: anywhere; line-height: 1.25; }
      .sub { opacity: 0.75; overflow-wrap: anywhere; }
      .chip {
        font-size: 0.7rem;
        padding: 0 0.4rem;
        border: 1px solid var(--border-color, #d5dbdb);
        border-radius: 999px;
        white-space: nowrap;
      }
      .actions { display: flex; gap: 0.35rem; flex-wrap: wrap; justify-content: flex-end; }
      .error { color: var(--color-danger, #e74c3c); font-weight: 600; }
      .hint { opacity: 0.75; margin: 0.4rem 0 0; }
      .invites { margin-top: 1rem; }
      form.invite { display: flex; flex-direction: column; gap: 0.75rem; align-items: stretch; }
      form.invite label { display: flex; flex-direction: column; gap: 0.2rem; font-weight: 600; }
      form.invite input[type='email'] { font: inherit; font-weight: normal; padding: 0.4rem 0.6rem; }
      form.invite select { font-weight: normal; }
      form.invite .btn { align-self: flex-start; padding: 0.35rem 1rem; font-size: inherit; }
      select { font: inherit; padding: 0.3rem 0.4rem; }
      .made { border: 2px solid var(--color-success, #27ae60); border-radius: 8px; padding: 0.75rem 1rem; margin-top: 1rem; }
      .made input { width: 100%; box-sizing: border-box; font: inherit; padding: 0.35rem 0.5rem; margin: 0.5rem 0; }
      .section { margin: 1rem 0; }
      @media (max-width: 700px) {
        thead { display: none; }
        table, tbody { display: block; }
        /* A row is a card: the cells (name, addresses, role or status) stack on the left, the buttons sit beside them, top right */
        tbody tr {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          column-gap: 0.75rem;
          padding: 0.5rem 0;
        }
        td { grid-column: 1; padding: 0.05rem 0; min-width: 0; }
        td:last-child { grid-column: 2; grid-row: 1 / span 3; align-self: start; }
        td:empty { display: none; }
        .actions { justify-content: flex-end; flex-wrap: nowrap; }
      }
    `,
  ]

  constructor() {
    super()
    this.space = null
    this._people = []
    this._counts = new Map()
    this._meId = null
    this._loaded = false
    this._query = ''
    this._sort = 'name'
    this._descending = false
    this._editing = null
    this._busy = false
    this._error = ''
  }

  /** Whether they may change people (names and addresses): anyone in a space of their own that is not view-only */
  get _canEdit(): boolean {
    return !this.space?.readOnly
  }

  override willUpdate(changed: Map<string, unknown>): void {
    if (!changed.has('space')) return
    const previous = changed.get('space') as Space | null | undefined
    if (this.space && previous?.id !== this.space.id) void this.load()
  }

  /** Read the people: names and what each leads from the space */
  async load(): Promise<void> {
    const space = this.space as Space
    const db = await openSpace(space.id)
    try {
      const [people, setlists, user] = await Promise.all([
        db.getAllPeople(),
        db.getAllSetlists(),
        getSignedInUser(),
      ])
      this._people = people.filter(isLive)
      this._counts = leaderCounts(people, setlists)
      this._meId =
        resolvePerson(people, chosenMeId(space.id))?.id ??
        people.find(each => isLive(each) && user && each.emails.includes(user.email))?.id ??
        null
    } finally {
      db.db?.close()
    }
    this._loaded = true
    // (a person who was merged or deleted from the editor is not there to edit any more)
    if (this._editing && !this._rows().some(row => row.key === this._editing)) this._closeEditor()
  }

  _rows(): PersonRow[] {
    return personRows({
      people: this._people,
      members: [],
      invites: [],
      counts: this._counts,
      meId: this._meId,
    })
  }

  _shown(): PersonRow[] {
    return sortRows(filterRows(this._rows(), this._query), this._sort, this._descending)
  }

  _sortBy(key: SortKey): void {
    if (this._sort === key) this._descending = !this._descending
    else {
      this._sort = key
      this._descending = false
    }
  }

  _ariaSort(key: SortKey): 'ascending' | 'descending' | 'none' {
    if (this._sort !== key) return 'none'
    return this._descending ? 'descending' : 'ascending'
  }

  /** Do something to the Team, saying what went wrong, and read the people again after */
  async _run(work: () => Promise<void>): Promise<void> {
    this._error = ''
    this._busy = true
    try {
      await work()
      await this.load()
    } catch (error) {
      this._error = whatToSay(error, t('people-failed'))
    } finally {
      this._busy = false
    }
  }

  _canEditRow(row: PersonRow): boolean {
    return row.kind !== 'invite' && (this._canEdit || row.isMe)
  }

  _edit(row: PersonRow): void {
    this._editing = row.key
    void this.updateComplete.then(() => this._editor.value?.show())
  }

  _closeEditor(): void {
    this._editing = null
    this._editor.value?.close()
  }

  _onEditorClosed = (event: Event): void => {
    // (not if it was opened again while it was closing: that is another person's)
    if (event.target === this._editor.value && !this._editor.value.open) this._editing = null
  }

  _onPeopleChanged = (): void => {
    void this.load()
  }

  /** What the page says under the list: what Edit does, or that it is for looking at */
  _hint(): string {
    return t(this._canEdit ? 'people-hint-personal' : 'people-hint-read-personal')
  }

  /** A person's row */
  _renderRow(row: PersonRow) {
    return html`<tr>
      <td>
        <span class="name">${row.name}</span>
        ${row.isMe ? html` <span class="chip">${t('people-you')}</span>` : nothing}
      </td>
      <td>${this._emails(row)}</td>
      <td><div class="actions">${this._renderActions(row)}</div></td>
    </tr>`
  }

  /** Every address, small, one under another */
  _emails(row: PersonRow) {
    return html`<ul class="emails">${row.emails.map(address => html`<li>${address}</li>`)}</ul>`
  }

  _renderActions(row: PersonRow) {
    return this._canEditRow(row)
      ? html`<button class="btn" aria-label=${t('people-edit-aria', { name: row.name })} @click=${() => this._edit(row)}>${t('people-edit')}</button>`
      : nothing
  }

  _renderEditor() {
    const row = this._rows().find(each => each.key === this._editing)
    if (!row) return nothing
    return html`
      ${
        row.person
          ? html`<space-people
              .spaceId=${(this.space as Space).id}
              .only=${row.person.id}
              @space-people:changed=${this._onPeopleChanged}
            ></space-people>`
          : nothing
      }
      ${this._error ? html`<p class="error" role="alert">✗ ${this._error}</p>` : nothing}
    `
  }

  override render() {
    if (!this.space) return nothing
    const members = this._shown()
    const total = this._rows().length
    const header = (
      key: SortKey,
      label: string
    ) => html`<th scope="col" aria-sort=${this._ariaSort(key)}>
      <button @click=${() => this._sortBy(key)}>${label}</button>
    </th>`
    const row = this._rows().find(each => each.key === this._editing)
    return html`
      <div class="panel">
        <div class="head">
          <h3>${t('people-heading-personal', { count: total })}</h3>
          ${
            total > SEARCH_FROM
              ? html`<input
                  type="search"
                  placeholder=${t('people-search')}
                  aria-label=${t('people-search')}
                  .value=${this._query}
                  @input=${(event: Event) => (this._query = (event.target as HTMLInputElement).value)}
                />`
              : nothing
          }
        </div>
        ${this._error && !this._editing ? html`<p class="error" role="alert">✗ ${this._error}</p>` : nothing}
        ${
          !this._loaded
            ? html`<p class="hint">${t('status-checking')}</p>`
            : members.length === 0
              ? html`<p class="hint">${t(this._query ? 'people-none' : 'people-none-personal')}</p>`
              : html`<table aria-label=${t('people-heading', { count: total })}>
                <thead>
                  <tr>
                    ${header('name', t('people-column-name'))}
                    <th scope="col">${t('people-column-email')}</th>
                    <th scope="col"><span class="sub">${t('people-column-actions')}</span></th>
                  </tr>
                </thead>
                <tbody>${members.map(each => this._renderRow(each))}</tbody>
              </table>`
        }
        <p class="hint">${this._hint()}</p>
      </div>
      <app-modal
        ${ref(this._editor)}
        size="large"
        heading=${row?.name ?? ''}
        @app-modal:close=${this._onEditorClosed}
      >${this._editing ? this._renderEditor() : nothing}</app-modal>
    `
  }
}
customElements.define('people-list', PeopleList)

declare global {
  interface HTMLElementTagNameMap {
    'people-list': PeopleList
  }
}
