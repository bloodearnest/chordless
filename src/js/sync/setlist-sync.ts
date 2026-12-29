/**
 * Whether what was changed in a setlist here has got to the server, as the setlist itself says it (`<setlist-sync-mark>`): what is in the
 * outbox (docs/SYNC_ARCHITECTURE.md), which only the device knows. A setlist with nothing there has nothing to say.
 */
import type { SpaceOutboxRecord } from '../data-types.ts'
import { ulidTime } from '../ulid.ts'

export type SetlistSync =
  /** Changed here, and not sent yet: it goes by itself. `since` is when (ms) */
  | { state: 'waiting'; since: number }
  /** The server did not take it, and it is not sent again by itself: `reason` is what it said */
  | { state: 'refused'; reason: string }
  /** The change is not this person's to make for everyone: it stays on this device, on purpose */
  | { state: 'mine' }

/** A change this young is about to go: nothing is said of it, or each edit would have a mark come and go */
export const SETTLE_MS = 10_000

export function setlistSync(
  entry: Pick<SpaceOutboxRecord, 'id' | 'refusal'> | undefined
): SetlistSync | null {
  if (!entry) return null
  if (!entry.refusal) return { state: 'waiting', since: ulidTime(entry.id) ?? 0 }
  return entry.refusal.status === 'forbidden'
    ? { state: 'mine' }
    : { state: 'refused', reason: entry.refusal.reason }
}

/** How long until there is something to say of it (0: now) */
export const settlesIn = (sync: SetlistSync | null, now = Date.now()): number =>
  sync?.state === 'waiting' ? Math.max(0, sync.since + SETTLE_MS - now) : 0
