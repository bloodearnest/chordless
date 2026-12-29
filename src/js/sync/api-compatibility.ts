import { answerOf } from '../account/api-answer.ts'
import { CLIENT_API_VERSION } from '../release-versions.ts'
import { fetchInTime, within } from '../utils/fetch-in-time.ts'

export const UPDATE_REQUIRED = 'CLIENT_UPDATE_REQUIRED'

function versions(value: unknown): value is number[] {
  return Array.isArray(value) && value.every(n => Number.isSafeInteger(n) && n > 0)
}

/** Omission is inconclusive. An older Worker might not know a newer client's version yet. */
function verdict(value: unknown): boolean | undefined {
  if (!value || typeof value !== 'object') return
  const { supported, retired } = value as Record<string, unknown>
  if (!versions(supported) || !supported.length || !versions(retired)) return
  if (retired.some(n => supported.includes(n))) return
  if (retired.includes(CLIENT_API_VERSION)) return true
  if (supported.includes(CLIENT_API_VERSION)) return false
}

/** Only network sync waits for this check. An open chart must stay playable. */
export class ApiCompatibility extends EventTarget {
  readonly key = `chordless:api-retired:${CLIENT_API_VERSION}`
  #retired = false
  #checking?: Promise<void>
  #revision = 0

  get retired() {
    return this.#retired
  }

  start(online = navigator.onLine) {
    try {
      this.#retired = localStorage.getItem(this.key) === '1'
    } catch {
      // An unavailable local store still allows a decision for this page.
    }
    if (online) void this.check()
  }

  check(): Promise<void> {
    this.#checking ??= this.#probe().finally(() => {
      this.#checking = undefined
    })
    return this.#checking
  }

  async #probe() {
    const revision = this.#revision
    try {
      const response = await fetchInTime(
        '/api/compatibility',
        { cache: 'no-store', credentials: 'omit' },
        within(2000)
      )
      if (response.status !== 200) return
      const retired = verdict(await answerOf('GET /api/compatibility', response))
      // A direct refusal during this check takes precedence over its older snapshot.
      if (retired !== undefined && revision === this.#revision) this.setRetired(retired)
    } catch {
      // Offline, timed out or an invalid reply. Keep the last confirmed decision.
    }
  }

  setRetired(retired: boolean) {
    this.#revision++
    if (retired === this.#retired) return
    this.#retired = retired
    try {
      if (retired) localStorage.setItem(this.key, '1')
      else localStorage.removeItem(this.key)
    } catch {
      // Keep the in-memory decision if storage is blocked.
    }
    this.dispatchEvent(new Event('change'))
  }

  /** A pending startup or reconnect check must finish before sending queued edits. */
  async canSync() {
    await this.#checking
    return !this.#retired
  }
}

export const apiCompatibility = new ApiCompatibility()
