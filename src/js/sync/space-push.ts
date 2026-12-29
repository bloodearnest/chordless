import type { SpaceOutboxRecord } from '../data-types.ts'
import type { SpaceOp, SpaceOpResult } from './space-data-types.ts'

/** What a sync sent that was accepted: the setlists, each at the version it was written at, and whether anything else */
export interface Written {
  setlists: { setlist: string; rev: number }[]
  other: boolean
}

export interface PushNotifications {
  pushed?: (written: Written) => void
  conflict?: () => void
  /** An edit was refused for good: why, and its id in the outbox */
  refused?: (reason: string, id: string) => void
}

interface Outbox {
  pending(): Promise<SpaceOutboxRecord[]>
  markSent(entries: SpaceOutboxRecord[]): Promise<void>
  settle(
    entry: SpaceOutboxRecord,
    result: SpaceOpResult
  ): Promise<{ conflict: boolean; refusal?: string }>
}

/**
 * Send at most one request under the caller's space lock. The caller supplies an authorised stream
 * and decides when to retry or pull. False means no work or a transport deferring the batch to the page.
 * Keep this usable in the service worker, without a window, timers or page telemetry.
 */
export async function pushSpaceBatch(
  store: Outbox,
  transport: { write(ops: SpaceOp[]): Promise<SpaceOpResult[] | null> },
  notify: PushNotifications = {}
): Promise<boolean> {
  const pending = (await store.pending()).filter(entry => !entry.refusal).slice(0, 100)
  if (!pending.length) return false
  await store.markSent(pending)
  const results = await transport.write(pending.map(entry => entry.change))
  if (results === null) return false
  if (results.length !== pending.length) throw new Error('Invalid space write response')
  // Check all statuses before settling even the first edit. A retry can recover a lost reply.
  for (const result of results) {
    if (!['ok', 'conflict', 'missing', 'forbidden', 'invalid'].includes(result?.status))
      throw new Error('Invalid space write result')
  }

  const written: Written = { setlists: [], other: false }
  for (const [index, entry] of pending.entries()) {
    const result = results[index]
    const settled = await store.settle(entry, result)
    if (settled.conflict) notify.conflict?.()
    if (settled.refusal) notify.refused?.(settled.refusal, entry.id)
    if (result.status === 'ok') {
      const { kind, id, op } = entry.change
      if (kind === 'setlist' && op === 'put')
        written.setlists.push({ setlist: id, rev: result.version })
      else written.other = true
    }
  }
  if (written.setlists.length > 0 || written.other) notify.pushed?.(written)
  return true
}
