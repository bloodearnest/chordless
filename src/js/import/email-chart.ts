/** The chart that came with a song of an emailed setlist, beside what the library has of the song (docs/EMAIL_IMPORT.md, "The chart of a song") */
import {
  type ChordDifferences,
  chordDifferences,
  closestByWords,
} from '../chart/chord-differences.ts'
import type { SongRecord } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { pairOf } from '../library/derived-rows.ts'
import { listVersions } from '../library/song-choice.ts'
import { namesOf } from '../library/song-versions.ts'
import { SAME_SONG } from './chart-differs.ts'
import type { LibrarySong } from './import-plan.ts'
import { readMarks } from './pdf-chart.ts'

/** A variant of a song, and how an emailed chart differs from it */
export interface ComparedVariant {
  song: SongRecord
  /** What to call it, beside the song's others */
  name: string
  differences: ChordDifferences
}

/** The variants a song lists, the one an emailed chart is closest to first: of two as close, the song's default, and then the last used */
export async function variantsLike(
  db: ChordlessDB,
  songId: string,
  chart: string
): Promise<ComparedVariant[]> {
  const { listed } = listVersions(await db.getSongVariants(songId))
  const names = await namesOf(db, listed)
  const { chordpro } = readMarks(chart)
  const compared = await Promise.all(
    listed.map(async song => {
      // (a lead sheet's variant is compared by the ChordPro it came with, as an import is)
      const { chordproFileId } = (await pairOf(db, song)).chart ?? song
      const text = (await db.getChordPro(chordproFileId))?.content ?? ''
      const { name } = names(song)
      return { song, name, differences: chordDifferences(text, chordpro) }
    })
  )
  const apart = ({ differences: { count, lines } }: ComparedVariant) =>
    count + lines.all - lines.same
  return compared.sort((a, b) => apart(a) - apart(b))
}

/** The library's song that has the words of an emailed chart, whatever either is called, or null */
export function songOfWords(chart: string, library: LibrarySong[]): LibrarySong | null {
  const closest = closestByWords(
    readMarks(chart).chordpro,
    library.map(of => ({ text: of.lyrics ?? '', of }))
  )
  return closest && closest.share >= SAME_SONG ? closest.of : null
}
