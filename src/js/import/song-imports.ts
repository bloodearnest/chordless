/** The page's calls for the songs waiting to be imported (worker/src/song-imports.ts): the signed-in account's own, on any of its devices */

import type { Route } from '../account/api-answer.ts'
import { callApi } from '../account/call-api.ts'
import { workerConnection } from '../account/worker-connection.ts'
import type { SongPart, WaitingSong } from './waiting-song.ts'

const call = <R extends Route>(route: R, given: Parameters<typeof callApi<R>>[1]) =>
  callApi(route, given, workerConnection())

/** A file to add, and what is known of it beside what it says itself */
export interface SongFileToAdd {
  part: SongPart
  content: string | ArrayBuffer
  name?: string
  /** The waiting song it is a file of: without one it joins the song that waits for it, or starts one */
  into?: string
  /** What the bookmarklet found on SongSelect's page */
  songSelect?: {
    title?: string
    ccli?: string | null
    pickedKey?: string | null
    /** The files it found SongSelect does not have for the song */
    lacks?: SongPart[]
  }
}

/** The query of a file: only what is known, and no longer than the Worker takes */
function queryOf({ name, into, songSelect }: SongFileToAdd) {
  const cut = (value: string | null | undefined, most = 200) => value?.slice(0, most) || undefined
  return {
    name: cut(name),
    import: cut(into),
    ...(songSelect && {
      source: 'songselect',
      title: cut(songSelect.title),
      ccli: cut(songSelect.ccli),
      pickedKey: cut(songSelect.pickedKey, 8),
      lacks: songSelect.lacks,
    }),
  }
}

/** All there is of a waiting song: its ChordPro, and its lead sheet as MusicXML */
export interface WaitingImport {
  import: WaitingSong
  chordpro: string | null
  musicxml: string | null
}

export const songImports = {
  /** Those waiting, newest first */
  async list(): Promise<WaitingSong[]> {
    return (await call('GET /api/v2/song-imports', {})).imports
  },
  /** One of them, with what is in its files */
  get(id: string): Promise<WaitingImport> {
    return call('GET /api/v2/song-imports/{importId}', { params: { importId: id } })
  },
  /** Add a file: the song it is now part of. It throws with the Worker's reason if it is not taken */
  async add(file: SongFileToAdd): Promise<WaitingSong> {
    const type = file.part === 'chart' ? 'text/plain' : 'application/pdf'
    const answer = await call('POST /api/v2/song-imports/files', {
      query: queryOf(file),
      body: new Blob([file.content], { type }),
    })
    return answer.import
  },
  /** It is somebody's own arrangement, whatever its chart says of CCLI */
  async markOwn(id: string): Promise<WaitingSong> {
    const given = { params: { importId: id }, body: { own: true } }
    return (await call('PATCH /api/v2/song-imports/{importId}', given)).import
  },
  /** Saved, or not wanted */
  async remove(id: string): Promise<void> {
    await call('DELETE /api/v2/song-imports/{importId}', { params: { importId: id } })
  },
}
