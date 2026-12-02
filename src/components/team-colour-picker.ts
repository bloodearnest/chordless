import { css, html, LitElement } from 'lit'
import { styleMap } from 'lit/directives/style-map.js'
import { TEAM_COLOURS } from '../js/team-colours.ts'
import { t } from '../js/text.ts'

/** A colour was chosen (a `#rrggbb`), or the choice was taken back (none) */
export class TeamColourChangeEvent extends Event {
  static readonly type = 'team-colour:change'
  readonly colour: string | null
  constructor(colour: string | null) {
    super(TeamColourChangeEvent.type, { bubbles: true, composed: true })
    this.colour = colour
  }
}

/** The palette's colours in words, in the palette's order, for a screen reader (the colour alone says nothing to it) */
const NAMES = () => [
  t('team-colour-blue'),
  t('team-colour-orange'),
  t('team-colour-green'),
  t('team-colour-purple'),
  t('team-colour-rose'),
  t('team-colour-ochre'),
  t('team-colour-teal'),
  t('team-colour-slate'),
]

/**
 * Where a church admin chooses the colour of a team's setlists' tags (docs/CHURCH_UI.md, "The home page"): the palette
 * (`team-colours.ts`) as buttons, the chosen one pressed. Pressing the chosen one takes the choice back, and the team has the
 * palette's next colour on each device again. The team's name is in each button's label, so that a list of teams has a
 * different one for each.
 *
 * @fires TeamColourChangeEvent - a colour was chosen, or taken back (null)
 */
export class TeamColourPicker extends LitElement {
  static override properties = {
    colour: { type: String },
    teamName: { type: String, attribute: 'team-name' },
    disabled: { type: Boolean },
  }

  /** The colour chosen, if one was */
  declare colour: string
  declare teamName: string
  declare disabled: boolean

  static override styles = css`
    :host {
      display: inline-flex;
    }
    .swatches {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }
    button {
      width: 2.75rem;
      height: 2.75rem;
      padding: 0;
      border-radius: 50%;
      border: 3px solid transparent;
      background: var(--swatch);
      cursor: pointer;
      box-shadow: inset 0 0 0 2px var(--bg-secondary, #fff);
    }
    button[aria-pressed='true'] {
      border-color: var(--text-color, #222);
    }
    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
    button:focus-visible {
      outline: 2px solid var(--color-primary, #2477ad);
      outline-offset: 2px;
    }
  `

  constructor() {
    super()
    this.colour = ''
    this.teamName = ''
    this.disabled = false
  }

  override render() {
    const names = NAMES()
    return html`<div class="swatches" role="group" aria-label=${t('team-colour-label', { team: this.teamName })}>
      ${TEAM_COLOURS.map((swatch, at) => {
        const chosen = swatch === this.colour.toLowerCase()
        return html`<button
          type="button"
          style=${styleMap({ '--swatch': swatch })}
          title=${names[at]}
          aria-label=${names[at]}
          aria-pressed=${chosen}
          ?disabled=${this.disabled}
          @click=${() => this.dispatchEvent(new TeamColourChangeEvent(chosen ? null : swatch))}
        ></button>`
      })}
    </div>`
  }
}
customElements.define('team-colour-picker', TeamColourPicker)

declare global {
  interface HTMLElementTagNameMap {
    'team-colour-picker': TeamColourPicker
  }
}
