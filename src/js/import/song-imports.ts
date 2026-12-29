/** The page's calls for the songs waiting to be imported (worker/src/song-imports.ts): the signed-in account's own, on any of its devices */

import { callWorker, type WorkerCall } from '../account/worker-call.ts'
import { workerConnection } from '../account/worker-connection.ts'
import type { SongPart, WaitingSong } from './waiting-song.ts'

const SONGS = '/api/song-imports'
const pathOf = (id: string) => `${SONGS}/${encodeURIComponent(id)}`

async function call<T>(request: WorkerCall): Promise<T> {
  return (await callWorker(request, workerConnection())).json() as Promise<T>
}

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
function queryOf({ name, into, songSelect }: SongFileToAdd): URLSearchParams {
  const query = new URLSearchParams()
  const set = (key: string, value: string | null | undefined, most = 200) => {
    if (value) query.set(key, value.slice(0, most))
  }
  set('name', name)
  set('import', into)
  if (!songSelect) return query
  query.set('source', 'songselect')
  set('title', songSelect.title)
  set('ccli', songSelect.ccli)
  set('pickedKey', songSelect.pickedKey, 8)
  for (const part of songSelect.lacks ?? []) query.append('lacks', part)
  return query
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
    return (await call<{ imports: WaitingSong[] }>({ path: SONGS })).imports
  },
  /** One of them, with what is in its files */
  get(id: string): Promise<WaitingImport> {
    return call({ path: pathOf(id) })
  },
  /** Add a file: the song it is now part of. It throws with the Worker's reason if it is not taken */
  async add(file: SongFileToAdd): Promise<WaitingSong> {
    const type = file.part === 'chart' ? 'text/plain' : 'application/pdf'
    const answer = await call<{ import: WaitingSong }>({
      method: 'POST',
      path: `${SONGS}/files?${queryOf(file)}`,
      body: new Blob([file.content], { type }),
    })
    return answer.import
  },
  /** It is somebody's own arrangement, whatever its chart says of CCLI */
  async markOwn(id: string): Promise<WaitingSong> {
    const path = pathOf(id)
    return (await call<{ import: WaitingSong }>({ method: 'PATCH', path, body: { own: true } }))
      .import
  },
  /** Saved, or not wanted */
  async remove(id: string): Promise<void> {
    await call({ method: 'DELETE', path: pathOf(id) })
  },
}
