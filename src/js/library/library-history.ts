/**
 * A song's history and its restore, asked of the Worker (docs/LIBRARY_HISTORY.md, slice 2; worker/src/library-history.ts). It is
 * server-first, like the church screens: it needs a connection, and a library kept on this device alone has none.
 */

import { callWorker } from '../account/worker-call.ts'
import { workerConnection } from '../account/worker-connection.ts'
import type { Space } from '../data-types.ts'

export interface HistoryEntry {
  id: string
  /** What happened: 'import', 'baseline', 'variant', 'edit', 'regenerate', 'rename', 'default', 'delete', 'restore', 'revert' */
  kind: string
  at: string
  version: number | null
  batch: string | null
  /** Counts and field names, never lyrics: `{fields: ['chart', 'title'], title: {from, to}}` */
  summary: { fields?: string[]; title?: { from: string; to: string } }
  /** Whether the chart was different after this entry: only then can it be compared or put back */
  changedChart: boolean
  /** The chart this entry left the song with (the song is at the newest entry that has the song's own) */
  contentHash: string | null
  /** Who did it: null once they are gone; `name` is null where they have not given one */
  actor: { name: string | null; me: boolean } | null
}

export interface HistoryOfSong {
  entries: HistoryEntry[]
  /** Whether this person may restore: a church admin, or the owner of a Personal library */
  mayRestore: boolean
  song: { version: number; contentHash: string | null; deletedAt?: string; key: string | null }
}

/** The song's path on the Worker, or null where its library is not kept there (so there is no history to ask for) */
export function songPath(
  space: Pick<Space, 'id' | 'server' | 'team'> | null | undefined,
  uuid: string
): string | null {
  const song = encodeURIComponent(uuid)
  if (space?.server)
    return `/api/libraries/${encodeURIComponent(space.server.libraryId)}/songs/${song}`
  if (space?.team?.churchId)
    return `/api/teams/${encodeURIComponent(space.team.id)}/library/songs/${song}`
  return null
}

async function call<T>(path: string, method: 'GET' | 'POST' | 'PATCH', body?: unknown): Promise<T> {
  return (await callWorker({ path, method, body }, workerConnection())).json() as Promise<T>
}

export const libraryHistory = {
  list: (song: string) => call<HistoryOfSong>(`${song}/history`, 'GET'),
  /** The ChordPro an entry left the song with */
  chart: async (song: string, entry: string) =>
    (await call<{ chordpro: string }>(`${song}/history/${entry}`, 'GET')).chordpro,
  /** Put an entry's chart back, from the version the person saw; the current chart can be kept as a variant with a name */
  restore: (song: string, entry: string, baseVersion: number, keepAsVariant?: string) =>
    call<{ song: { version: number } }>(`${song}/history/${entry}/restore`, 'POST', {
      baseVersion,
      ...(keepAsVariant === undefined ? {} : { keepAsVariant: { label: keepAsVariant } }),
    }),
  /** Bring a deleted song back (the restore of #520), from the version the person saw */
  restoreSong: (song: string, baseVersion: number) =>
    call<unknown>(song, 'PATCH', { deleted: false, baseVersion }),
}
