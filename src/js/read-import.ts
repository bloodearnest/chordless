/**
 * Reading a song that has arrived to be imported (docs/IMPORT_WIZARD.md): its chart, its lead sheet, where it is from, and how it compares
 * with the library's. Nothing is written here, so that what an import would do can be looked at before it is done: `save-import.ts` does it.
 */
import type { SongRecord } from './data-types.ts'
import type { ChordlessDB } from './db.ts'
import { pairOf } from './derived-rows.ts'
import {
  chartWithLeadSheet,
  type KeptMelody,
  type LeadSheetOutcome,
  type MelodyRead,
} from './lead-sheet.ts'
import { type ChartComparison, compareCharts, originOfChart } from './library-repair.ts'
import { type SongDetails, songDetailsToChordpro } from './lyrics-chordpro.ts'
import { ChordProParser } from './parser.ts'
import type { Score } from './score.ts'
import { findExistingSong } from './song-utils.ts'
import type { StagedPdf } from './stage-pdf.ts'

const parser = new ChordProParser()

/** The most the Worker takes of a PDF (`worker/src/library-pdf.ts`) */
const MAX_STAGED_PDF = 1024 * 1024

/** A song arriving to be imported (from a file, pasted text or the bookmarklet) */
export interface IncomingSong {
  name?: string
  chordproText?: string
  /** SongSelect's details for a song it has no ChordPro for: its lyrics are made into a minimal chart (lyrics-chordpro.ts) */
  songDetails?: SongDetails
  metadata?: {
    title?: string
    ccliNumber?: string | null
    /** The key picked on SongSelect's page, to start from for a setlist: the chart is in the song's own. Null for none */
    pickedKey?: string | null
    /** The files SongSelect does not have for the song, as the bookmarklet found */
    lacks?: ('chart' | 'sheet')[]
  }
  source?: string
  /** Why it cannot be imported, if it cannot */
  skip?: string
  /** The song's SongSelect lead sheet (a PDF), in the chart's key: read for the melody's range, and not kept */
  leadSheet?: ArrayBuffer
  /** The lead sheet once it is staged and read by the Worker (a PDF chosen with its ChordPro is staged to be paired with it) */
  staged?: StagedPdf
  /** The lead sheet's music, where the Worker has read it already (a song that waited to be imported) */
  score?: Score
}

/** The library's own copy of a song that has arrived */
export interface ExistingSong {
  /** The version that is the song, for a setlist */
  song: SongRecord
  /** The version that has the ChordPro chart, which the one coming is compared with (not `song` where that is its lead sheet's version) */
  chart: SongRecord
  text: string
  comparison: ChartComparison
}

/** All that is known of a song that has arrived, before any of it is saved */
export interface ReadSong {
  title: string
  ccliNumber: string | null
  /** The chart, with its melody's range in it where the lead sheet gave one */
  chordproText: string
  /** Where it is from: SongSelect for a download of its own, though it came as a file or as text */
  origin?: string
  /** The library's, where it has the song */
  existing?: ExistingSong
  /** What came of the lead sheet, and what was read from it (`LeadSheetRead`) */
  outcome?: LeadSheetOutcome
  melody?: MelodyRead
  notes?: KeptMelody
  sheet?: Score
  /** The lead sheet's PDF, staged on the server */
  stageId?: string
}

/** The chart of a song that has arrived: its ChordPro, or one made from the lyrics SongSelect has for it; '' for none */
export function chartTextOf({ chordproText, songDetails }: IncomingSong): string {
  return chordproText || (songDetails && songDetailsToChordpro(songDetails)) || ''
}

/**
 * The lead sheet of a song, staged with the Worker, which reads it and keeps the PDF, unless it was staged already to be paired with its
 * chart. One that could not be staged is one that could not be read.
 */
async function readSheet(
  { leadSheet, staged, score }: IncomingSong,
  chordproText: string,
  stage?: (pdf: ArrayBuffer) => Promise<StagedPdf>
) {
  // (what the reader is given is not looked at: it has the music)
  if (score) return chartWithLeadSheet(chordproText, new ArrayBuffer(0), async () => score)
  let failure: unknown
  // (a lead sheet is about 125 KB: one over what the Worker takes is not one, and is not sent)
  if (
    stage &&
    !staged &&
    leadSheet instanceof ArrayBuffer &&
    leadSheet.byteLength <= MAX_STAGED_PDF
  ) {
    try {
      staged = await stage(leadSheet)
    } catch (error) {
      failure = error
    }
  }
  const read = await chartWithLeadSheet(chordproText, leadSheet, async () => {
    if (failure) throw failure
    return staged?.score ?? null
  })
  return { ...read, stageId: staged?.stageId }
}

/** The library's copy of a song, by CCLI number or else title, and how its ChordPro chart compares with the one that has arrived */
async function findInLibrary(
  db: ChordlessDB,
  ccliNumber: string | null,
  title: string,
  chordproText: string
): Promise<ExistingSong | undefined> {
  const song = await findExistingSong(ccliNumber, title, db)
  if (!song) return undefined
  // (what is compared is the ChordPro version, which is not what the song plays where its lead sheet's version is)
  const chart = (await pairOf(db, song)).chart ?? song
  const text = (await db.getChordPro(chart.chordproFileId))?.content ?? ''
  return { song, chart, text, comparison: compareCharts(text, chordproText) }
}

/** Read a song that has a chart (`chartTextOf`), and look for it in the library. `stage` stages a PDF with the Worker, which reads it: not needed for a song whose music is read */
export async function readSong(
  incoming: IncomingSong,
  db: ChordlessDB,
  stage?: (pdf: ArrayBuffer) => Promise<StagedPdf>
): Promise<ReadSong> {
  const { chordproText, ...sheet } = await readSheet(incoming, chartTextOf(incoming), stage)
  // As createSong does: the chart's own title and CCLI number win
  const said = parser.parse(chordproText).metadata
  const ccliNumber = said.ccliSongNumber || said.ccli || incoming.metadata?.ccliNumber || null
  const title = said.title || incoming.metadata?.title || 'Untitled'
  return {
    ...sheet,
    title,
    ccliNumber,
    chordproText,
    origin: originOfChart(incoming.source, chordproText),
    existing: await findInLibrary(db, ccliNumber, title, chordproText),
  }
}
