/**
 * The address of the question that is asked once songs are imported, "Do you want to add them to a setlist?" (docs/IMPORT_WIZARD.md): the
 * library they are in, and each song, with the key to start from where it is not the song's own. It is all in the URL, so that a phone that
 * starts the app again asks it still.
 */

/** A song that was imported, and the key it is to go into a setlist in until the person says: null for one whose key is not known */
export interface SavedSong {
  uuid: string
  key: string | null
}

export interface SavedSongs {
  /** The library they are in, as this device knows it */
  spaceId: string
  songs: SavedSong[]
}

export function savedSongsUrl({ spaceId, songs }: SavedSongs): string {
  const params = new URLSearchParams({ in: spaceId })
  for (const { uuid, key } of songs) params.append('saved', key ? `${uuid}:${key}` : uuid)
  return `/import-song?${params}`
}

/** The songs an address asks about, or null for one that asks about none */
export function savedSongsIn(params: URLSearchParams): SavedSongs | null {
  const spaceId = params.get('in')
  const songs = params.getAll('saved').map(said => {
    const [uuid = '', key] = said.split(':')
    return { uuid, key: key || null }
  })
  return spaceId && songs.length ? { spaceId, songs } : null
}
