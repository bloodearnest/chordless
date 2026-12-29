/**
 * The setlists read from forwarded emails that wait for the signed-in account (worker/src/email-imports.ts), as the
 * app's notifications: a toast the first time this device sees each one, with a way to open it, and a dot on the
 * menu button and an item in the menu while any wait. On iOS, and in Safari on a Mac, the reply's link opens in the
 * browser, not the app installed from it, so the person switches to the app themselves: this is what tells them,
 * whatever page it opens on.
 *
 * The Worker is asked when the app starts, whenever it comes back to the foreground (as it does from Mail), when it
 * goes back online, and when the Import a Setlist page makes or dismisses one. It is told to the page as
 * `WaitingImportsEvent` on window.
 */

import { goTo } from '../app/navigation.ts'
import { getSignedInUser } from '../spaces/people.ts'
import { t } from '../text.ts'
import { toast } from '../toast.ts'
import { emailImports, type WaitingImport } from './email-imports.ts'

/** The setlists from email waiting changed (sent on window) */
export class WaitingImportsEvent extends Event {
  static readonly type = 'waiting-imports:change'
  readonly waiting: WaitingImport[]
  constructor(waiting: WaitingImport[]) {
    super(WaitingImportsEvent.type)
    this.waiting = waiting
  }
}

/** The ids this device has told the person of, so each is told once (a convenience: kept in localStorage) */
const TOLD = 'chordless:email-imports-told'

/** How soon after a look another is made when the app comes back (a quick switch away and back is not news) */
const MIN_GAP_MS = 15 * 1000

/** How long after the app starts it first looks */
const FIRST_LOOK_AFTER_MS = 2000

export interface WaitingDeps {
  list: () => Promise<WaitingImport[]>
  signedIn: () => Promise<unknown>
  toast: typeof toast
  go: (url: string) => unknown
  /** The page's path: the import page needs no toast about itself */
  path: () => string
  now: () => number
}

export class WaitingImports {
  #deps: WaitingDeps
  #waiting: WaitingImport[] = []
  #lastLook = 0
  #looking: Promise<void> | null = null

  constructor(deps: Partial<WaitingDeps> = {}) {
    this.#deps = {
      list: emailImports.list,
      signedIn: getSignedInUser,
      toast,
      go: goTo,
      path: () => location.pathname,
      now: Date.now,
      ...deps,
    }
  }

  /** The ones waiting, as last looked */
  get waiting(): WaitingImport[] {
    return this.#waiting
  }

  /** Look now, and whenever the app comes back to the foreground or online */
  start(firstLookAfterMs = FIRST_LOOK_AFTER_MS): void {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.look()
    })
    window.addEventListener('online', () => void this.look({ force: true }))
    // (not while the app is still loading what it needs to start: it is news, not what the page is for)
    setTimeout(() => void this.look({ force: true }), firstLookAfterMs)
  }

  /** Ask the Worker what waits (at most once in a short while, unless forced) */
  look({ force = false } = {}): Promise<void> {
    if (this.#looking) return this.#looking
    if (!force && this.#deps.now() - this.#lastLook < MIN_GAP_MS) return Promise.resolve()
    this.#lastLook = this.#deps.now()
    this.#looking = this.#look().finally(() => {
      this.#looking = null
    })
    return this.#looking
  }

  async #look(): Promise<void> {
    let waiting: WaitingImport[]
    try {
      waiting = (await this.#deps.signedIn()) ? await this.#deps.list() : []
    } catch (error) {
      // (offline, or the Worker is down: what was known stays, and the next look tries again)
      console.warn('[EmailImport] Could not look for setlists from email:', error)
      return
    }
    this.#set(waiting)
    this.#tell(waiting)
  }

  /** One was made or dismissed on this device: it is gone at once, without asking */
  gone(id: string): void {
    this.#set(this.#waiting.filter(each => each.id !== id))
  }

  #set(waiting: WaitingImport[]): void {
    const same =
      waiting.length === this.#waiting.length &&
      waiting.every((each, i) => each.id === this.#waiting[i]?.id)
    this.#waiting = waiting
    if (!same) window.dispatchEvent(new WaitingImportsEvent(waiting))
  }

  /** A toast for the ones this device has not told of yet, unless the person is on the page that shows them */
  #tell(waiting: WaitingImport[]): void {
    const told = readTold()
    const fresh = waiting.filter(each => !told.includes(each.id))
    // (what is still waiting is kept, so the list does not grow)
    writeTold(waiting.map(each => each.id))
    if (!fresh.length || this.#deps.path().startsWith('/import-setlist')) return
    const [one] = fresh
    if (fresh.length === 1 && one) {
      this.#deps.toast(
        t('toast-email-import-waiting', { name: one.name || t('email-import-untitled') }),
        {
          action: {
            label: t('toast-email-import-open'),
            run: () => void this.#deps.go(`/import-setlist/${encodeURIComponent(one.id)}`),
          },
        }
      )
      return
    }
    this.#deps.toast(t('toast-email-imports-waiting', { count: fresh.length }), {
      action: {
        label: t('toast-email-import-open'),
        run: () => void this.#deps.go('/import-setlist'),
      },
    })
  }
}

function readTold(): string[] {
  try {
    const told = JSON.parse(localStorage.getItem(TOLD) ?? '[]') as unknown
    return Array.isArray(told) ? told.filter(each => typeof each === 'string') : []
  } catch {
    return []
  }
}

function writeTold(ids: string[]): void {
  try {
    localStorage.setItem(TOLD, JSON.stringify(ids))
  } catch {
    // (storage off: it may be told again)
  }
}

export const waitingImports = new WaitingImports()

declare global {
  interface GlobalEventHandlersEventMap {
    [WaitingImportsEvent.type]: WaitingImportsEvent
  }
}
