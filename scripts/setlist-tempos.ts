/** What `fill-setlist-tempos.ts` works out, apart from reading the backup and writing to Cloudflare, so that it is tested */

import { ChordProParser } from '../src/js/chart/parser.ts'
import { tempoBpm } from '../src/js/chart/tempo.ts'
import { chartFields } from '../src/js/library/song-add.ts'

export interface StoredSetlist {
  setlist_id: string
  date: string
  /** The library its songs are in: the church's, or the person's own */
  library_id: string
  /** Its entries, as JSON */
  songs: string
  version: number
}

interface Entry {
  songUuid: string
  tempo: number | null
}

/** The tempo a song's chart gives, as a device that has just taken the song shows it */
export const tempoOfChart = (chordpro: string): number | null =>
  tempoBpm(chartFields(new ChordProParser().parse(chordpro).metadata).tempo)

const sql = (text: string) => `'${text.replaceAll("'", "''")}'`

/**
 * The setlist with a tempo for each song that had none and whose library's song has one, as the statement that writes it; null if there is
 * nothing to fill. The statement names the version it was worked out from, so that a setlist changed since is left as it is.
 */
export function fillTempos(
  setlist: StoredSetlist,
  tempoOf: (library: string, songUuid: string) => number | null,
  now: string
): { filled: number; left: number; statement: string | null } {
  let filled = 0
  let left = 0
  const entries = (JSON.parse(setlist.songs) as Entry[]).map(entry => {
    if (entry.tempo != null) return entry
    const tempo = tempoOf(setlist.library_id, entry.songUuid)
    if (tempo === null) {
      left++
      return entry
    }
    filled++
    return { ...entry, tempo }
  })
  const statement = filled
    ? `UPDATE setlists SET songs = ${sql(JSON.stringify(entries))}, version = version + 1, modified_at = ${sql(now)} WHERE setlist_id = ${sql(setlist.setlist_id)} AND version = ${setlist.version};`
    : null
  return { filled, left, statement }
}
