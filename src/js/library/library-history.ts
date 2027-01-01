/**
 * A song's history and its restore, asked of the Worker (docs/LIBRARY_HISTORY.md, slice 2; worker/src/library-history.ts). It is
 * server-first, like the church screens: it needs a connection, and a library kept on this device alone has none.
 */

import type { Route } from '../account/api-answer.ts'
import { callApi } from '../account/call-api.ts'
import { workerConnection } from '../account/worker-connection.ts'
import type { LibraryRoot } from './library-root.ts'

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

/** A song of a library on the Worker */
export interface SongThere {
  root: LibraryRoot
  songId: string
}
const paramsOf = ({ root, songId }: SongThere) => ({ scopeId: root.scopeId, songId })

const call = <R extends Route>(route: R, given: Parameters<typeof callApi<R>>[1]) =>
  callApi(route, given, workerConnection())

export const libraryHistory = {
  list: (song: SongThere): Promise<HistoryOfSong> =>
    call(`GET ${song.root.at}/songs/{songId}/history`, { params: paramsOf(song) }),
  /** The ChordPro an entry left the song with */
  chart: async (song: SongThere, entryId: string) =>
    (
      await call(`GET ${song.root.at}/songs/{songId}/history/{entryId}`, {
        params: { ...paramsOf(song), entryId },
      })
    ).chordpro,
  /** Put an entry's chart back, from the version the person saw; the current chart can be kept as a version with a name */
  restore: (song: SongThere, entryId: string, baseVersion: number, keepAsVariant?: string) =>
    call(`POST ${song.root.at}/songs/{songId}/history/{entryId}/restore`, {
      params: { ...paramsOf(song), entryId },
      body: {
        baseVersion,
        ...(keepAsVariant === undefined ? {} : { keepAsVariant: { label: keepAsVariant } }),
      },
    }),
  /** Bring a deleted song back (the restore of #520), from the version the person saw */
  restoreSong: (song: SongThere, baseVersion: number) =>
    call(`PATCH ${song.root.at}/songs/{songId}`, {
      params: paramsOf(song),
      body: { deleted: false, baseVersion },
    }),
}
