/**
 * Taking a space off this device (docs/SPACES.md). It is not something a person asks for: a team that was deleted from its
 * church goes (team-memberships.ts), and a team reset starts afresh (space-reset.ts). The space's own copy on Chordless is
 * not touched.
 */

import type { Space } from '../data-types.ts'
import { forgetSync } from '../sync/last-sync.ts'
import { deleteSpace } from './space.ts'

/** Remove a space from this device */
export async function removeSpaceFromDevice(space: Space): Promise<void> {
  // (what it holds in a library, with libraries on, goes with it)
  await (await import('./library-scope.ts')).removeFromLibrary(space.id)
  await deleteSpace(space.id)
  forgetSync(space.id)
}
