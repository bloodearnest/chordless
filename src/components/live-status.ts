import { html, LitElement, nothing } from 'lit'
import type { LiveStatus } from '../js/sync/live-channel.ts'
import { t } from '../js/text.ts'
import './icon.ts'

/** The leader pressed the icon on a song: everyone is to be moved to it */
export class LiveLeadEvent extends Event {
  static readonly type = 'live-status:lead'
  constructor() {
    super(LiveLeadEvent.type, { bubbles: true, composed: true })
  }
}

/** The most the badge has room for */
const MOST_COUNTED = 9

/**
 * The live icon in the header of a setlist (docs/LIVE_SYNC.md): grey while the channel is down, a blue radio symbol once it is up and this device
 * can only receive, a blue circle with a white symbol for a leader (a writer on a team's setlist), who also sees how many other devices have the
 * setlist open. On a song a leader can press it, to move everyone to that song. It is not there where there is no room to join.
 *
 * It is in the page and not in a shadow root, as the header's layout goes by it (`.live-status`, style.css).
 *
 * Usage:
 *   <live-status .sync=${'connected'} .leader=${true} .others=${2} .onSong=${true}></live-status>
 *
 * @fires LiveLeadEvent - a leader pressed it on a song
 */
export class LiveStatusIcon extends LitElement {
  static override properties = {
    sync: { attribute: false },
    leader: { attribute: false },
    others: { attribute: false },
    onSong: { attribute: false },
  }

  /** Whether the channel is up; null where there is none */
  declare sync: LiveStatus | null
  /** Whether the person may move everyone */
  declare leader: boolean
  /** How many other devices have the setlist open: the leader's to see */
  declare others: number
  /** Whether a song is shown, and not the overview */
  declare onSong: boolean

  constructor() {
    super()
    this.sync = null
    this.leader = false
    this.others = 0
    this.onSong = false
  }

  override createRenderRoot() {
    return this
  }

  get #canLead(): boolean {
    return this.sync !== null && this.leader && this.onSong
  }

  #label(): string {
    if (this.leader && this.others > 0) {
      const count = { count: this.others }
      return this.#canLead ? t('live-status-lead-others', count) : t('live-status-others', count)
    }
    if (this.#canLead) return t('live-status-lead')
    if (this.sync === 'connected') return t('live-status-connected')
    return this.sync === 'offline' ? t('live-status-offline') : t('live-status-connecting')
  }

  #press(): void {
    if (this.#canLead) this.dispatchEvent(new LiveLeadEvent())
  }

  override render() {
    const { sync, leader, others } = this
    const label = this.#label()
    const role = sync === 'connected' ? (leader ? 'leader' : 'follower') : nothing
    const isCounted = sync !== null && leader && others > 0
    return html`
      <button
        class="live-status"
        id="live-status"
        aria-label=${label}
        title=${label}
        aria-disabled=${this.#canLead ? 'false' : 'true'}
        data-sync=${sync ?? nothing}
        data-role=${role}
        data-lead=${this.#canLead ? 'true' : nothing}
        data-others=${isCounted ? (others > MOST_COUNTED ? `${MOST_COUNTED}+` : others) : nothing}
        ?hidden=${sync === null}
        @click=${this.#press}
      >
        <app-icon name="radio" size="24"></app-icon>
      </button>
    `
  }
}

customElements.define('live-status', LiveStatusIcon)

declare global {
  interface HTMLElementTagNameMap {
    'live-status': LiveStatusIcon
  }
  interface GlobalEventHandlersEventMap {
    [LiveLeadEvent.type]: LiveLeadEvent
  }
}
