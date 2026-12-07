/**
 * A church's activity feed, asked of the Worker (docs/LIBRARY_HISTORY.md, slice 3; worker/src/church-activity.ts), and what this device
 * has seen of it. It is server-first: it needs a connection.
 */
import { callWorker } from './worker-call.ts'
import { workerConnection } from './worker-connection.ts'

export interface ActivityItem {
  id: string
  /** 'import', 'variant', 'edit', 'regenerate', 'rename', 'default', 'delete', 'restore' or 'revert' */
  kind: string
  at: string
  summary: { fields?: string[]; title?: { from: string; to: string } }
  /** Shared by the entries of one import, which are one item; `count` is how many songs it had (1 for an entry of its own) */
  batch: string | null
  count: number
  /** The song it is about (its title is null where the song is gone for good); null for an entry that is about the church itself */
  song: { uuid: string; songId: string | null; title: string | null; deleted: boolean } | null
  /** Who did it: null once they are gone; `name` is null where they have not given one */
  actor: { name: string | null; me: boolean } | null
}

/** The kinds the filter offers together: 'all' is no filter */
export const KIND_GROUPS = {
  all: [],
  imports: ['import', 'variant'],
  edits: ['edit', 'regenerate', 'rename', 'default', 'revert'],
  deletions: ['delete', 'restore'],
} as const
export type KindGroup = keyof typeof KIND_GROUPS

export interface ActivityQuery {
  group?: KindGroup
  person?: string
  song?: string
  /** The oldest entry already shown: the page is the ones before it */
  before?: string
}

async function call<T>(path: string, query: Record<string, string> = {}): Promise<T> {
  const response = await callWorker({ path, method: 'GET', query }, workerConnection())
  return response.json() as Promise<T>
}

const church = (id: string) => `/api/churches/${encodeURIComponent(id)}/activity`

export const churchActivity = {
  list: (churchId: string, { group = 'all', person, song, before }: ActivityQuery = {}) =>
    call<{ items: ActivityItem[]; more: boolean }>(church(churchId), {
      ...(group === 'all' ? {} : { kinds: KIND_GROUPS[group].join(',') }),
      ...(person ? { person } : {}),
      ...(song ? { song } : {}),
      ...(before ? { before } : {}),
    }),
  /** How many items are new to this person since the entry (none given: all of them) */
  newCount: async (churchId: string, since: string | null) =>
    (await call<{ count: number }>(`${church(churchId)}/new`, since ? { since } : {})).count,
  /** The songs one import added */
  batch: async (churchId: string, batch: string) =>
    (
      await call<{ songs: { uuid: string; songId: string | null; title: string | null }[] }>(
        `${church(churchId)}/batch/${encodeURIComponent(batch)}`
      )
    ).songs,
}

const seenKey = (churchId: string) => `activity-seen-${churchId}`

/** The newest entry this device has shown the person, for a church (kept on the device alone) */
export function lastSeen(churchId: string): string | null {
  try {
    return localStorage.getItem(seenKey(churchId))
  } catch {
    return null
  }
}

export function markSeen(churchId: string, entry: string): void {
  try {
    localStorage.setItem(seenKey(churchId), entry)
  } catch {
    // (a device that will not keep it: the marker is as it was, which is only a count that stays up)
  }
}
