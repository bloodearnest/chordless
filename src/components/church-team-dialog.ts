import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { ChurchTeam } from '../js/church-client.ts'
import { t } from '../js/text.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { buttonStyles } from './shared-styles.ts'
import type { TeamColourChangeEvent } from './team-colour-picker.ts'
import './team-colour-picker.ts'

/**
 * An admin changed the team in the dialog: renamed it (`name` is what they typed, as it is: the Worker trims it and refuses what
 * is not a name), chose its colour (`colour`, a `#rrggbb`) or took the choice back (null), or asked for it to be archived
 */
export class ChurchTeamDialogEvent extends Event {
  static readonly type = 'church-team-dialog:change'
  readonly action: 'rename' | 'colour' | 'archive'
  readonly team: ChurchTeam
  readonly name: string
  readonly colour: string | null
  constructor(
    action: 'rename' | 'colour' | 'archive',
    team: ChurchTeam,
    options: { name?: string; colour?: string | null } = {}
  ) {
    super(ChurchTeamDialogEvent.type, { bubbles: true, composed: true })
    this.action = action
    this.team = team
    this.name = options.name ?? ''
    this.colour = options.colour ?? null
  }
}

/**
 * One live team of a church, for an admin to change (docs/CHURCH_UI.md): its name, the colour of its setlists' tags, and
 * Archive. A dialog, since none of it is done often, and it keeps a team's row to its name. Presentational: what is asked for
 * goes up as a `ChurchTeamDialogEvent`, and the page makes the change and says when to close it.
 */
export class ChurchTeamDialog extends LitElement {
  static override properties = {
    team: { attribute: false },
    locked: { type: Boolean },
  }
  /** The team being changed, as the page has it now (a colour just chosen shows at once); none when it is not live any more */
  declare team: ChurchTeam | null
  declare locked: boolean
  _modal: Ref<AppModal> = createRef()

  static override styles = [
    buttonStyles,
    css`
      form, .section { display: flex; flex-direction: column; gap: 0.75rem; }
      .section { margin-top: 1.25rem; }
      label { display: flex; flex-direction: column; gap: 0.25rem; }
      h3 { margin: 0; font-size: var(--font-ui); }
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

  open() {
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
    else this.dispatchEvent(new ChurchTeamDialogEvent('rename', team, { name }))
  }

  _colour(event: TeamColourChangeEvent) {
    // (the picker's own event stops here: it does not say which team, and the page hears this one)
    event.stopPropagation()
    if (this.team)
      this.dispatchEvent(new ChurchTeamDialogEvent('colour', this.team, { colour: event.colour }))
  }

  _archive() {
    if (this.team) this.dispatchEvent(new ChurchTeamDialogEvent('archive', this.team))
  }

  override render() {
    const team = this.team
    return html`<app-modal ${ref(this._modal)} size="small" heading=${t('church-team-edit-heading')}>${
      team
        ? html`<form @submit=${this._save}>
            <label>${t('church-team-name')}<input name="name" required maxlength="200" autocomplete="off" .value=${team.name}></label>
            <button class="btn primary" ?disabled=${this.locked}>${t('church-console-save')}</button>
          </form>
          <div class="section"><h3>${t('church-team-colour')}</h3>
            <team-colour-picker team-name=${team.name} .colour=${team.colour ?? ''} ?disabled=${this.locked} @team-colour:change=${this._colour}></team-colour-picker>
          </div>
          <div class="section">
            <button class="btn danger archive" ?disabled=${this.locked} @click=${this._archive}>${t('church-console-archive')}</button>
          </div>`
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
