/**
 * A Personal space that was moved to Chordless as one account, on a device that is now signed in as another (docs/ACCOUNT.md):
 * the Worker answers "No such library" to every sync, as the library is the first account's. Nothing of the first account's is
 * sent to the second without being asked, so there is one way on, and it is the person's to take: start a new, empty
 * Personal space (what is on this device is removed), or leave it, and sign in as the account it belongs to.
 */

import { TeamError } from '../account/worker-call.ts'
import type { Space } from '../data-types.ts'

/** The Worker says the library is not one this account has */
export function isLibraryLost(error: unknown): boolean {
  return (
    error instanceof TeamError && error.status === 404 && /no such library/i.test(error.message)
  )
}

/** What the person chose: a new, empty Personal space, or to leave it as it is for now */
export type LostChoice = 'empty' | 'later'

export interface LostDeps {
  ask(space: Pick<Space, 'name'>): Promise<LostChoice>
  /** Remove what the space holds here, forget where its sync stood, and make it a Personal space that is not on the server */
  startEmpty(space: Space): Promise<void>
}

/** The spaces already asked about since the page loaded: it is asked once, not at every sync */
const asked = new Set<string>()

/** Forget what was asked (a test's) */
export function forgetLost(): void {
  asked.clear()
}

/**
 * The person is asked what to do with the space, once. True if it was started again (sync it as a new one); false if it is as
 * it was, which is not an answer to hide: the caller says why the space cannot sync.
 */
export async function handleLostLibrary(space: Space, deps: LostDeps): Promise<boolean> {
  if (asked.has(space.id)) return false
  asked.add(space.id)
  if ((await deps.ask(space)) !== 'empty') return false
  await deps.startEmpty(space)
  return true
}
