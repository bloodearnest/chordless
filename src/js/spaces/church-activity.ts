/**
 * A church's activity feed, asked of the Worker (docs/LIBRARY_HISTORY.md, slice 3; worker/src/church-activity.ts), and how far the person has
 * read it, which the Worker keeps with their membership so that every device of theirs agrees. It is server-first: it needs a connection.
 */
import type { Route } from '../account/api-answer.ts'
import { callApi } from '../account/call-api.ts'
import { workerConnection } from '../account/worker-connection.ts'

export interface ActivityItem {
  id: string
  /** 'import', 'version', 'edit', 'regenerate', 'rename', 'default', 'delete', 'restore', 'revert', or about the church's people: 'invited', 'joined', 'removed' or 'left' */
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
  imports: ['import', 'version'],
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

const call = <R extends Route>(route: R, given: Parameters<typeof callApi<R>>[1]) =>
  callApi(route, given, workerConnection())

export const churchActivity = {
  list: (
    churchId: string,
    { group = 'all', person, song, before }: ActivityQuery = {}
  ): Promise<{ items: ActivityItem[]; more: boolean; seen: string | null }> =>
    call('GET /api/v2/churches/{churchId}/activity', {
      params: { churchId },
      query: {
        ...(group === 'all' ? {} : { kinds: KIND_GROUPS[group].join(',') }),
        ...(person ? { person } : {}),
        ...(song ? { song } : {}),
        ...(before ? { before } : {}),
      },
    }),
  /** How many items are new to this person: newer than what they have read, and not their own */
  newCount: async (churchId: string) =>
    (await call('GET /api/v2/churches/{churchId}/activity/new', { params: { churchId } })).count,
  /** The person has been shown the feed as far as this entry: on every device of theirs, and never moving back */
  markSeen: (churchId: string, entry: string) =>
    call('POST /api/v2/churches/{churchId}/activity/seen', {
      params: { churchId },
      body: { entry },
    }),
  /** Whether this person gets the daily email of what changed (an admin's to turn on), and whether they may */
  digest: (churchId: string) =>
    call('GET /api/v2/churches/{churchId}/activity/digest', { params: { churchId } }),
  setDigest: (churchId: string, enabled: boolean) =>
    call('PUT /api/v2/churches/{churchId}/activity/digest', {
      params: { churchId },
      body: { enabled },
    }),
  /** The songs one import added */
  batch: async (churchId: string, batchId: string) =>
    (
      await call('GET /api/v2/churches/{churchId}/activity/batch/{batchId}', {
        params: { churchId, batchId },
      })
    ).songs,
}
