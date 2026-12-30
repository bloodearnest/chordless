import type { Space } from '../data-types.ts'

/** One wake-up per signed-in space. The existing outbox holds all the edits. */
const prefix = 'chordless-setlists-v1:'
export interface Delivery {
  spaceId: string
  account: string
  authUpdatedAt: string
  teamId: string | null
  libraryId: string
}

export function deliveryFor(
  space: Space,
  account: string,
  authUpdatedAt: string,
  mode: 'upload' | 'refresh' = 'upload'
): Delivery | undefined {
  if (!account || !authUpdatedAt) return
  const team = space.team
  if (team && (!team.churchId || !team.followed)) return
  if (mode === 'upload' && (space.readOnly || team?.role === 'reader')) return
  const libraryId = team?.churchId ?? space.server?.libraryId
  if (!libraryId) return
  return { spaceId: space.id, account, authUpdatedAt, teamId: team?.id ?? null, libraryId }
}

export function libraryName(delivery: Delivery): string {
  return delivery.teamId ? `church-${delivery.libraryId}` : 'personal'
}

export function readDelivery(tag: string): Delivery | undefined {
  if (!tag.startsWith(prefix)) return
  try {
    const value = JSON.parse(tag.slice(prefix.length))
    const present = (id: unknown) => typeof id === 'string' && id.length > 0
    if (
      present(value.spaceId) &&
      present(value.account) &&
      present(value.authUpdatedAt) &&
      present(value.libraryId) &&
      (value.teamId === null || present(value.teamId))
    )
      return value
  } catch {
    // Ignore malformed or obsolete registrations.
  }
}

/** Support can be advertised but disabled by browser settings or a private profile. */
export async function requestDelivery(delivery: Delivery, registration: () => Promise<unknown>) {
  try {
    const worker = (await registration()) as
      | { sync?: { register(tag: string): Promise<void> } }
      | undefined
    if (!worker?.sync) return 'unsupported'
    await worker.sync.register(prefix + JSON.stringify(delivery))
    return 'registered'
  } catch {
    return 'failed'
  }
}

interface PeriodicManager {
  getTags(): Promise<string[]>
  register(tag: string, options: { minInterval: number }): Promise<void>
  unregister(tag: string): Promise<void>
}

/** Foreground sync runs frequently. Leave an existing timer alone across those checks. */
export async function requestRefresh(
  delivery: Delivery,
  registration: () => Promise<unknown>,
  permission: () => Promise<string>
) {
  try {
    const worker = (await registration()) as { periodicSync?: PeriodicManager } | undefined
    const manager = worker?.periodicSync
    if (!manager) return 'unsupported'
    if ((await permission()) !== 'granted') return 'denied'
    const tag = prefix + JSON.stringify(delivery)
    const tags = await manager.getTags()
    for (const old of tags) {
      if (old !== tag && readDelivery(old)?.spaceId === delivery.spaceId)
        await manager.unregister(old)
    }
    if (tags.includes(tag)) return 'existing'
    await manager.register(tag, { minInterval: 12 * 60 * 60 * 1000 })
    return 'registered'
  } catch {
    return 'failed'
  }
}
