/** Tempos as they are stored: a number of BPM, whatever a chart or an older record says */
import type { SongInput, SongRecord, TempoInput } from '../data-types.ts'

/** A tempo (number, or a chart's text such as '72' or '150 (1/8)') as a number of BPM, or null */
export function tempoBpm(tempo: TempoInput): number | null {
  const [bpm] = (tempo && String(tempo).match(/\d+/)) || []
  return bpm === undefined ? null : parseInt(bpm, 10)
}

/**
 * Tempos are stored as numbers of BPM. The save methods of `ChordlessDB` (db.ts) convert them, so
 * whatever a caller passes (a chart's text, from an import or an older
 * record), what's stored is a number or null.
 */
function numericTempo(tempo: TempoInput): number | null | undefined {
  if (typeof tempo === 'number') return tempo
  return tempo == null ? (tempo as null | undefined) : tempoBpm(tempo)
}

/** The song with its tempo and original tempo as numbers */
export function withNumericSongTempos(song: SongInput): SongRecord {
  const tempo = numericTempo(song.tempo)
  const originalTempo = numericTempo(song.originalTempo)
  if (tempo === song.tempo && originalTempo === song.originalTempo) return song as SongRecord
  return { ...song, tempo: tempo ?? null, originalTempo: originalTempo ?? null }
}

/** The setlist with each song's tempo a number (older setlists may hold a chart's text) */
export function withNumericTempos<T extends { songs?: { tempo?: TempoInput }[] }>(setlist: T): T {
  if (!Array.isArray(setlist?.songs)) return setlist
  return {
    ...setlist,
    songs: setlist.songs.map(entry =>
      entry.tempo === numericTempo(entry.tempo)
        ? entry
        : { ...entry, tempo: numericTempo(entry.tempo) }
    ),
  }
}
