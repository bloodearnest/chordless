import { css, html, LitElement, nothing } from 'lit'
import { DataChangeEvent, touches } from '../js/data-changes.ts'
import type { IconName } from '../js/icons.ts'
import { withSpace } from '../js/spaces/all-spaces.ts'
import { type SetlistSync, setlistSync, settlesIn } from '../js/sync/setlist-sync.ts'
import { reportError } from '../js/telemetry/telemetry.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage } from '../js/utils/errors.ts'
import './icon.ts'

const LOOKS: Record<SetlistSync['state'], { icon: IconName; label: () => string }> = {
  waiting: { icon: 'cloud-upload', label: () => t('setlist-sync-waiting') },
  refused: { icon: 'warning', label: () => t('setlist-sync-refused') },
  mine: { icon: 'device', label: () => t('setlist-sync-mine') },
}

/**
 * Says that a setlist has changes that are not on the server: waiting to go, not accepted, or this person's alone. Nothing where there are none.
 *
 * In a list it is given what to say (`sync`), and is a mark beside the setlist. In a setlist's header it is given the setlist (`setlistId`,
 * `spaceId`): it looks for itself, again each time the setlist is saved or synced, and is a button that says what it means.
 */
export class SetlistSyncMark extends LitElement {
  static override properties = {
    sync: { attribute: false },
    setlistId: { attribute: false },
    spaceId: { attribute: false },
  }

  declare sync: SetlistSync | null
  declare setlistId: string | undefined
  declare spaceId: string | undefined

  #timer: ReturnType<typeof setTimeout> | undefined
  /** Counts the looks, so that the answer to an earlier one does not replace a later one's */
  #look = 0

  constructor() {
    super()
    this.sync = null
  }

  static override styles = css`
    :host {
      display: inline-flex;
      flex-shrink: 0;
      color: inherit;
    }

    /* (with nothing to say it is not there at all: in the header it would still have the gap beside it, which cut the date off on a small phone) */
    :host([hidden]) {
      display: none;
    }

    .mark {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      opacity: 0.7;
    }

    .refused {
      color: var(--warning-text, #b35900);
      opacity: 1;
    }

    button {
      width: var(--header-button, 2.5rem);
      height: var(--header-button, 2.5rem);
      padding: 0;
      border: none;
      border-radius: 50%;
      background: transparent;
      color: inherit;
      cursor: pointer;
    }

    /* (on the header, which is dark in both themes) */
    button.refused {
      color: #ffb84d;
    }
  `

  readonly #changed = ({ change }: DataChangeEvent) => {
    if (this.setlistId && touches(change, 'setlist', this.setlistId)) void this.#read()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    window.addEventListener(DataChangeEvent.type, this.#changed)
    void this.#read()
  }

  override disconnectedCallback(): void {
    window.removeEventListener(DataChangeEvent.type, this.#changed)
    clearTimeout(this.#timer)
    this.#look++
    super.disconnectedCallback()
  }

  override willUpdate(changed: Map<PropertyKey, unknown>): void {
    this.hidden = !this.sync
    if (changed.has('setlistId') || changed.has('spaceId')) void this.#read()
  }

  /** Look in the outbox for the setlist, where it was given one */
  async #read(): Promise<void> {
    const { setlistId, spaceId } = this
    if (!setlistId || !spaceId) return
    const look = ++this.#look
    try {
      const unsent = await withSpace(spaceId, db => db.getUnsentSetlists())
      if (look !== this.#look) return
      this.#show(setlistSync(unsent.get(setlistId)))
    } catch (error) {
      reportError(error, { 'chordless.error.where': 'setlist-sync-mark.read' })
    }
  }

  /** Say it, once there is something to say of it */
  #show(sync: SetlistSync | null): void {
    clearTimeout(this.#timer)
    const wait = settlesIn(sync)
    if (wait === 0) {
      this.sync = sync
      return
    }
    this.sync = null
    this.#timer = setTimeout(() => void this.#read(), wait)
  }

  #explain = (): void => {
    const { sync, setlistId, spaceId } = this
    if (sync?.state === 'waiting') toast(t('setlist-sync-waiting-detail'))
    else if (sync?.state === 'mine') toast(t('setlist-sync-mine-detail'))
    else if (sync && setlistId && spaceId)
      toast(t('setlist-sync-refused-detail'), {
        details: sync.reason,
        action: {
          label: t('action-try-again'),
          run: () => void this.#retry(setlistId, spaceId),
        },
      })
  }

  /** Send this setlist again: what else was refused is left as it is (it would all be refused, and told of, again) */
  async #retry(setlistId: string, spaceId: string): Promise<void> {
    try {
      await withSpace(spaceId, db => db.retrySetlist(setlistId))
      const { syncSpaceDataFor } = await import('../js/sync/space-data-runtime.ts')
      await syncSpaceDataFor(spaceId, { trigger: 'manual' })
    } catch (error) {
      toast(t('space-data-refused'), { kind: 'error', details: errorMessage(error) })
    }
    await this.#read()
  }

  override render() {
    const { sync } = this
    if (!sync) return nothing
    const { icon, label } = LOOKS[sync.state]
    return this.setlistId
      ? html`<button class="mark ${sync.state}" aria-label=${label()} title=${label()} @click=${this.#explain}>
          <app-icon name=${icon} size="22"></app-icon>
        </button>`
      : html`<span class="mark ${sync.state}" role="img" aria-label=${label()} title=${label()}>
          <app-icon name=${icon} size="18"></app-icon>
        </span>`
  }
}

customElements.define('setlist-sync-mark', SetlistSyncMark)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-sync-mark': SetlistSyncMark
  }
}
