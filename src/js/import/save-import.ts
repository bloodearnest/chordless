/**
 * Saving a song that was read to be imported (`read-import.ts`) in the library on this device (docs/IMPORT_WIZARD.md, docs/SONG_VERSIONS.md,
 * "Import"). Sending it to the server is `keep-import.ts`.
 */
import type { SongRecord } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { isLeadSheetVersion } from '../library/derived-rows.ts'
import type { ChartComparison } from '../library/library-repair.ts'
import { createSong } from '../library/song-add.ts'
import { importAsOriginal, importAsVariant, replaceSong } from '../library/song-change.ts'
import { otherNumber } from '../library/song-identity.ts'
import { isSongSelects, SONGSELECT } from '../library/song-source.ts'
import type { Score } from '../score/score.ts'
import { catchUpSource } from './keep-import.ts'
import { type KeptMelody, keepMelody } from './lead-sheet.ts'
import { type ImportedSheet, importLeadSheet } from './lead-sheet-import.ts'
import type { ReadSong } from './read-import.ts'

/**
 * What to do with a chart of a song the library has: import it as the original (the library's
 * chart becomes a variant), import it as a variant (the library's stays the original), update
 * the library's chart with it, or not import it
 */
export type DuplicateChoice = 'as-original' | 'as-variant' | 'update' | 'use-existing'

/** What saving a song came to */
interface SavedSong {
  /** The version that is the song, for a setlist or to open: the lead sheet's, where keeping the sheet has made that the default */
  song: SongRecord
  /** The version that has the ChordPro chart */
  chart: SongRecord
  /** What came of its lead sheet: the versions it made */
  sheet?: ImportedSheet
}

/** What saving a song that has just been read came to */
export interface SavedRead extends SavedSong {
  /** The versions that are new in the library */
  made: SongRecord[]
  /** The library's record of where the song is from said a file, or nothing, and now says SongSelect */
  sourceSet: boolean
}

/** A song the library has, and what to do with the chart that has arrived for it */
export interface DuplicateSong {
  song: SongRecord
  chart?: SongRecord
  chordproText: string
  existingText?: string
  comparison?: ChartComparison
  notes?: KeptMelody
  sheetScore?: Score
  source?: string
  importUser?: string
}

/**
 * Put a song's lead sheet beside its ChordPro chart, if one was read: the song has two versions, with nothing asked
 * (docs/SONG_VERSIONS.md). A melody that came with no sheet to put (a chart that has its range already, and a sheet with nothing sung)
 * is kept as it was. A version made from a lead sheet is no chart to put one beside.
 */
async function keepSheet(
  db: ChordlessDB,
  chart: SongRecord,
  chartText: string,
  sheet: Score | undefined,
  notes: KeptMelody | undefined
): Promise<Pick<SavedSong, 'sheet'>> {
  if (isLeadSheetVersion(chart)) return {}
  if (!sheet) {
    if (notes) await keepMelody(db, chart.uuid, notes)
    return {}
  }
  return { sheet: await importLeadSheet(db, chart, chartText, sheet) }
}

const playedOf = (song: SongRecord, sheet: ImportedSheet | undefined): SongRecord =>
  sheet?.version.isDefault ? sheet.version : song

/** The version of a saved song that its lead sheet's PDF is the PDF of */
export const sheetVersionOf = ({ sheet, chart }: SavedSong): SongRecord => sheet?.version ?? chart

/**
 * Save a song that was read and has nothing to be asked: one the library lacks, or has with the same ChordPro chart, which is put together
 * with its lead sheet. Null for one it has with another chart, where a person says what to do (`saveDuplicate`). `separate` is for one they
 * say is another song than the library's of the same title: it is saved as a song the library lacks.
 */
export async function saveNew(
  db: ChordlessDB,
  read: ReadSong,
  importUser: string | undefined,
  { separate = false } = {}
): Promise<SavedRead | null> {
  const { chordproText, title, ccliNumber, origin } = read
  const existing = separate ? undefined : read.existing
  if (existing && existing.comparison.verdict !== 'identical') return null
  // (if it is now known to be SongSelect's, the library's record of where it is from, which said a file, or nothing, catches up)
  const improved = existing && (await catchUpSource(db, existing.chart, origin))
  const chart =
    improved ??
    existing?.chart ??
    (await createSong(
      chordproText,
      { ccliNumber, title, importSource: origin, importUser, separate },
      db
    ))
  const kept = await keepSheet(db, chart, chordproText, read.sheet, read.notes)
  return {
    ...kept,
    song: playedOf(existing?.song ?? chart, kept.sheet),
    chart,
    made: existing ? [] : [chart, ...(kept.sheet?.made ?? [])],
    sourceSet: Boolean(improved),
  }
}

/** Do what is chosen with the chart: the version that is now the song for a setlist, and the one that has the ChordPro */
async function saveChart(
  db: ChordlessDB,
  item: DuplicateSong,
  choice: DuplicateChoice,
  name: string | undefined
): Promise<{ song: SongRecord; chart: SongRecord }> {
  const { song, chordproText } = item
  const chart = item.chart as SongRecord
  const incoming = { importSource: item.source ?? '', importUser: item.importUser }
  if (choice === 'as-original') {
    const { added } = await importAsOriginal(song.uuid, chordproText, incoming, name, db)
    return { song: added, chart: added }
  }
  if (choice === 'as-variant') {
    // (the library's chart stays the song the setlists see; the new variant is its own)
    const added = await importAsVariant(song.uuid, chordproText, incoming, name, db)
    return { song: added, chart: added }
  }
  if (choice === 'use-existing') return { song, chart }
  // (a song with its lead sheet's version alone is given its chart: what the lead sheet made is never written over)
  if (isLeadSheetVersion(chart)) {
    return {
      song,
      chart: await importAsVariant(song.uuid, chordproText, incoming, 'Original', db),
    }
  }
  let replaced = await replaceSong(chart.uuid, chordproText, incoming, db)
  // (what the detector found was of the chart that is gone: with no lead sheet to compare the new one with, nothing is known of it)
  if (!item.sheetScore && replaced.detection && item.comparison?.verdict !== 'same-chart') {
    replaced = (await db.updateSong(chart.uuid, row => {
      row.detection = null
    })) as SongRecord
  }
  /* v8 ignore next -- the song goes only if it is deleted while its chart is being replaced */
  return { song: (await db.getSong(song.uuid)) ?? song, chart: replaced }
}

/** Save a song the library has, as a person chose. `name` is what to call the one of two that is not the song's default */
export async function saveDuplicate(
  db: ChordlessDB,
  item: DuplicateSong,
  choice: DuplicateChoice,
  name?: string
): Promise<SavedSong> {
  const { song, chart } = await saveChart(db, item, choice, name)
  // (the lead sheet is kept with the song whichever chart is taken: it is put beside the one the library now has)
  const text = choice === 'use-existing' ? (item.existingText as string) : item.chordproText
  const kept = await keepSheet(db, chart, text, item.sheetScore, item.notes)
  return { ...kept, song: playedOf(song, kept.sheet), chart }
}

/**
 * Whether a song the library has is updated with no question: it is the same song (the same
 * words and chords, whatever else differs, even the key), and the chart coming is no less the
 * authority than the library's: a chart from SongSelect is not replaced by one that is not, nor one with a CCLI
 * number by one with another
 */
export function updatesWithoutAsking({
  comparison,
  chart,
  source,
  ccliNumber,
}: Pick<DuplicateSong, 'comparison' | 'chart' | 'source'> & {
  /** The one coming's */
  ccliNumber?: string | null
}): boolean {
  const verdict = comparison?.verdict
  const sameSong = verdict === 'same-chart' || verdict === 'other-key'
  const lesser = isSongSelects(chart as SongRecord) && source !== SONGSELECT
  return sameSong && !lesser && !otherNumber(chart?.ccliNumber, ccliNumber)
}
