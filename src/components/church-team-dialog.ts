import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { ChurchTeam } from '../js/church-client.ts'
import { t } from '../js/text.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { buttonStyles } from './shared-styles.ts'

/** An admin renamed a team (`name` is what they typed, as it is: the Worker trims it and refuses what is not a name) */
export class ChurchTeamRenameEvent extends Event {
  static readonly type = 'church-team-dialog:rename'
  readonly team: ChurchTeam
  readonly name: string
  constructor(team: ChurchTeam, name: string) {
    super(ChurchTeamRenameEvent.type, { bubbles: true, composed: true })
    this.team = team
    this.name = name
  }
}

/** One team of a church, for an admin to change (its name, for now): a dialog, since it is not a thing done often */
export class ChurchTeamDialog extends LitElement {
  static override properties = {
    team: { attribute: false },
    locked: { type: Boolean },
  }
  /** The team being changed */
  declare team: ChurchTeam | null
  declare locked: boolean
  _modal: Ref<AppModal> = createRef()

  static override styles = [
    buttonStyles,
    css`
      form { display: flex; flex-direction: column; gap: 1rem; }
      label { display: flex; flex-direction: column; gap: 0.25rem; }
      input {
        box-sizing: border-box; width: 100%; min-height: 2.75rem; padding: 0.5rem 0.75rem;
        border: 1px solid var(--border-color, #d5dbdb); border-radius: 4px;
        background: var(--bg-color, white); color: var(--text-color, #1a1a1a); font: inherit;
      }
      .btn { min-height: 2.75rem; }
    `,
  ]

  constructor() {
    super()
    this.team = null
    this.locked = false
  }

  /** Open it for a team */
  open(team: ChurchTeam) {
    this.team = team
    void this.updateComplete.then(() => this._modal.value?.show())
  }

  close() {
    this._modal.value?.close()
  }

  _save(event: Event) {
    event.preventDefault()
    const team = this.team
    if (!team) return
    const name = String(new FormData(event.currentTarget as HTMLFormElement).get('name') ?? '')
    // (the same name is nothing to change)
    if (name.trim() === team.name) this.close()
    else this.dispatchEvent(new ChurchTeamRenameEvent(team, name))
  }

  override render() {
    const team = this.team
    return html`<app-modal ${ref(this._modal)} size="small" heading=${t('church-team-edit-heading')}>${
      team
        ? html`<form @submit=${this._save}>
          <label>${t('church-team-name')}<input name="name" required maxlength="200" autocomplete="off" .value=${team.name}></label>
          <button class="btn primary" ?disabled=${this.locked}>${t('church-console-save')}</button>
        </form>`
        : nothing
    }</app-modal>`
  }
}
customElements.define('church-team-dialog', ChurchTeamDialog)

declare global {
  interface HTMLElementTagNameMap {
    'church-team-dialog': ChurchTeamDialog
  }
}
