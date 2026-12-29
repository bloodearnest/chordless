/**
 * What the page that asks the person to choose between the two versions of a song reads and does (docs/SONG_CLASH.md). The page
 * (`components/song-clash.ts`) is given these as properties, so that it is tested, and photographed, without a library.
 */

import { workerConnection } from '../account/worker-connection.ts'
import type { LibraryClashKind, Space } from '../data-types.ts'
import { findSong, withSpace } from '../spaces/all-spaces.ts'
import { listSpaces } from '../spaces/space.ts'
import { t } from '../text.ts'
import {
  type ClashResolution,
  libraryRoot,
  resolveSongClash,
  type SongClashView,
  viewSongClash,
} from './library-song-sync.ts'
import type { ClashedSong } from './song-clash-telling.ts'

/** A song that clashes, as the page shows it */
export interface ClashPageData {
  uuid: string
  title: string
  kind: LibraryClashKind
  /** Where the other version is, in words: "your library", "your church's library" */
  library: string
  /** The library's version of the song when it was read: what a choice is made over */
  shownVersion: number
  device: { chart: string; key: string | null; title: string; variantLabel: string; isDefault: boolean; origin: string | null } // biome-ignore format: one line
  other: { chart: string; key: string | null; title: string; variantLabel: string; isDefault: boolean; origin: string | null } // biome-ignore format: one line
  /** Whether the person may send this device's version to the library (a reader may not) */
  canSend: boolean
}

/** A song waiting for a choice, in the list */
export interface ClashListItem {
  uuid: string
  title: string
  library: string
}

/** Where a space's songs are kept by the library, or nothing for a space with no library on the server */
export function libraryRootOf(space: Space): string | null {
  if (space.team?.churchId) return libraryRoot.team(space.team.id)
  if (space.server) return libraryRoot.personal(space.server.libraryId)
  return null
}

export const libraryNameOf = (space: Space) =>
  space.team?.churchId
    ? space.team.churchName
      ? t('song-clash-library-church', { church: space.team.churchName })
      : t('song-clash-library-church-unnamed')
    : t('song-clash-library-personal')

/** What the page shows of a song that clashes, from what the sync read, and the space the song is in */
export function clashPageData(view: SongClashView, space: Space): ClashPageData {
  const { song, library } = view
  const clash = song.libraryClash as NonNullable<typeof song.libraryClash>
  return {
    uuid: song.uuid,
    title: song.title,
    kind: clash.kind,
    library: libraryNameOf(space),
    shownVersion: library.song.version,
    device: {
      chart: view.deviceChart,
      key: song.key,
      title: song.title,
      variantLabel: song.variantLabel,
      isDefault: song.isDefault,
      origin: song.importSource ?? null,
    },
    other: {
      chart: library.chart,
      key: library.song.key,
      title: library.song.title,
      variantLabel: library.song.variantLabel,
      isDefault: library.song.isDefault,
      origin: library.song.importSource ?? null,
    },
    // (a reader of a church's library may take its version, not send one: docs/SONG_CLASH.md)
    canSend: !space.team?.churchId || space.team.role !== 'reader',
  }
}

/* v8 ignore start -- wiring to the real spaces, databases and Worker: the page is tested with these given */

/** The song that clashes, and the library's version of it now, or nothing if it does not clash (any longer) */
export async function loadClash(uuid: string): Promise<ClashPageData | undefined> {
  const found = await findSong(uuid)
  const root = found ? libraryRootOf(found.space) : null
  if (!found || !root) return undefined
  const view = await withSpace(found.space.id, db =>
    viewSongClash(root, db, workerConnection(), uuid)
  )
  return view ? clashPageData(view, found.space) : undefined
}

/** The person's choice, over the version they were shown */
export async function chooseClash(
  data: ClashPageData,
  resolution: Pick<ClashResolution, 'choice' | 'keepDevice'>
): Promise<void> {
  const found = await findSong(data.uuid)
  const root = found ? libraryRootOf(found.space) : null
  if (!found || !root) throw new Error('The song is not in a library on the server')
  await withSpace(found.space.id, db =>
    resolveSongClash(root, db, workerConnection(), data.uuid, {
      ...resolution,
      shownVersion: data.shownVersion,
    })
  )
}

/** Every song, in any of the person's spaces, that is waiting for a choice */
export async function listClashes(): Promise<ClashListItem[]> {
  const items: ClashListItem[] = []
  for (const space of await listSpaces()) {
    const songs = await withSpace(space.id, db => db.getAllSongs())
    for (const song of songs)
      if (song.libraryClash)
        items.push({ uuid: song.uuid, title: song.title, library: libraryNameOf(space) })
  }
  return items
}

/** The songs of a space that wait for a choice, for the toast that tells of them */
export async function waitingClashes(spaceId: string): Promise<ClashedSong[]> {
  const songs = await withSpace(spaceId, db => db.getAllSongs())
  return songs
    .filter(song => song.libraryClash)
    .map(song => ({
      uuid: song.uuid,
      title: song.title,
      version: (song.libraryClash as NonNullable<typeof song.libraryClash>).version,
    }))
}

/* v8 ignore stop */
