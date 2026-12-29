/**
 * A church's activity feed, asked of the Worker (docs/LIBRARY_HISTORY.md, slice 3; worker/src/church-activity.ts), and how far the person has
 * read it, which the Worker keeps with their membership so that every device of theirs agrees. It is server-first: it needs a connection.
 */
import { callWorker } from '../account/worker-call.ts'
import { workerConnection } from '../account/worker-connection.ts'

export interface ActivityItem {
  id: string
  /** 'import', 'variant', 'edit', 'regenerate', 'rename', 'default', 'delete', 'restore', 'revert', or about the church's people: 'invited', 'joined', 'removed' or 'left' */
  kind: string
  at: string
  summary: {
    fields?: string[]
    title?: { from: string; to: string }
    /** For the church's people: the role they were invited to, or had; and, for an admin, the address an invitation was for (for a month) */
    role?: string
    email?: string
  }
  /** Shared by the entries of one import, which are one item; `count` is how many songs it had (1 for an entry of its own) */
  batch: string | null
  count: number
  /** The song it is about (its title is null where the song is gone for good); null for an entry that is about the church itself */
  song: { uuid: string; songId: string | null; title: string | null; deleted: boolean } | null
  /** Who did it: null once they are gone; `name` is null where they have not given one */
  actor: { name: string | null; me: boolean } | null
  /** The person a change to the church's people was about (the one invited has no account yet); null once they are gone */
  subject: { name: string | null; me: boolean } | null
}

/** The kinds the filter offers together: 'all' is no filter */
export const KIND_GROUPS = {
  all: [],
  imports: ['import', 'variant'],
  edits: ['edit', 'regenerate', 'rename', 'default', 'revert'],
  deletions: ['delete', 'restore'],
  people: ['invited', 'joined', 'removed', 'left'],
} as const
export type KindGroup = keyof typeof KIND_GROUPS

export interface ActivityQuery {
  group?: KindGroup
  person?: string
  song?: string
  /** The oldest entry already shown: the page is the ones before it */
  before?: string
}

async function call<T>(
  path: string,
  query: Record<string, string> = {},
  body?: unknown,
  method: 'GET' | 'POST' | 'PUT' = body === undefined ? 'GET' : 'POST'
): Promise<T> {
  const response = await callWorker({ path, method, query, body }, workerConnection())
  return response.json() as Promise<T>
}

const church = (id: string) => `/api/churches/${encodeURIComponent(id)}/activity`

export const churchActivity = {
  list: (churchId: string, { group = 'all', person, song, before }: ActivityQuery = {}) =>
    call<{ items: ActivityItem[]; more: boolean; seen: string | null }>(church(churchId), {
      ...(group === 'all' ? {} : { kinds: KIND_GROUPS[group].join(',') }),
      ...(person ? { person } : {}),
      ...(song ? { song } : {}),
      ...(before ? { before } : {}),
    }),
  /** How many items are new to this person: newer than what they have read, and not their own */
  newCount: async (churchId: string) =>
    (await call<{ count: number }>(`${church(churchId)}/new`)).count,
  /** The person has been shown the feed as far as this entry: on every device of theirs, and never moving back */
  markSeen: (churchId: string, entry: string) =>
    call<{ seen: string }>(`${church(churchId)}/seen`, {}, { entry }),
  /** Whether this person gets the daily email of what changed (an admin's to turn on), and whether they may */
  digest: (churchId: string) =>
    call<{ enabled: boolean; mayEnable: boolean }>(`${church(churchId)}/digest`),
  setDigest: (churchId: string, enabled: boolean) =>
    call<{ enabled: boolean; mayEnable: boolean }>(
      `${church(churchId)}/digest`,
      {},
      { enabled },
      'PUT'
    ),
  /** The songs one import added */
  batch: async (churchId: string, batch: string) =>
    (
      await call<{ songs: { uuid: string; songId: string | null; title: string | null }[] }>(
        `${church(churchId)}/batch/${encodeURIComponent(batch)}`
      )
    ).songs,
}
