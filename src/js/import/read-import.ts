/**
 * Reading a song that has arrived to be imported (docs/IMPORT_WIZARD.md): its chart, its lead sheet, where it is from, and how it compares
 * with the library's. Nothing is written here, so that what an import would do can be looked at before it is done: `save-import.ts` does it.
 */

import { ChordProParser } from '../chart/parser.ts'
import type { SongRecord } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { pairOf } from '../library/derived-rows.ts'
import {
  type ChartComparison,
  type ChartVerdict,
  compareCharts,
  originOfChart,
} from '../library/library-repair.ts'
import { findSongsLike } from '../library/song-identity.ts'
import type { Score } from '../score/score.ts'
import { chartWithLeadSheet, type KeptMelody } from './lead-sheet.ts'

const parser = new ChordProParser()

/** A song to be read: its chart, and what is known of it beside what the chart says */
interface SongToRead {
  chordproText: string
  title: string
  ccliNumber: string | null
  /** Where it is from: SongSelect, or a file */
  source: string
  /** Its lead sheet's music, as the Worker read it: null for none */
  score: Score | null
}

/** The library's own copy of a song that has arrived */
export interface ExistingSong {
  /** The version that is the song, for a setlist */
  song: SongRecord
  /** The version that has the ChordPro chart, which the one coming is compared with (not `song` where that is its lead sheet's version) */
  chart: SongRecord
  text: string
  comparison: ChartComparison
  /** Whether it has its lead sheet: one that has none is given the one that comes */
  hasSheet: boolean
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
  /** What was read from the lead sheet (`LeadSheetRead`) */
  notes?: KeptMelody
  sheet?: Score
}

/** The chart with its melody's range in it, from the song's lead sheet, which the Worker has read */
function readSheet({ chordproText, score }: SongToRead) {
  if (!score) return Promise.resolve({ chordproText })
  // (what the reader is given is not looked at: it has the music)
  return chartWithLeadSheet(chordproText, new ArrayBuffer(0), async () => score)
}

/** How alike two charts are, the closest first */
const CLOSEST: ChartVerdict[] = [
  'identical',
  'same-chart',
  'other-key',
  'different-chords',
  'different-words',
]

/**
 * The library's copy of a song, by CCLI number or else title, and how its ChordPro chart compares with the one that has arrived. Where the
 * library has several songs of the title, it is the one whose chart is closest
 */
async function findInLibrary(
  db: ChordlessDB,
  ccliNumber: string | null,
  title: string,
  chordproText: string
): Promise<ExistingSong | undefined> {
  const found = await Promise.all(
    (await findSongsLike(ccliNumber, title, db)).map(song => existingSong(db, song, chordproText))
  )
  const place = ({ comparison }: ExistingSong) => CLOSEST.indexOf(comparison.verdict)
  return found.sort((a, b) => place(a) - place(b))[0]
}

/** A song of the library, beside the chart that has arrived */
async function existingSong(
  db: ChordlessDB,
  song: SongRecord,
  chordproText: string
): Promise<ExistingSong> {
  // (what is compared is the ChordPro version, which is not what the song plays where its lead sheet's version is)
  const pair = await pairOf(db, song)
  const chart = pair.chart ?? song
  const text = (await db.getChordPro(chart.chordproFileId))?.content ?? ''
  return {
    song,
    chart,
    text,
    comparison: compareCharts(text, chordproText),
    hasSheet: Boolean(pair.sheet),
  }
}

/** Read a song, and look for it in the library */
export async function readSong(incoming: SongToRead, db: ChordlessDB): Promise<ReadSong> {
  const { chordproText, ...sheet } = await readSheet(incoming)
  // As createSong does: the chart's own title and CCLI number win
  const said = parser.parse(chordproText).metadata
  const ccliNumber = said.ccliSongNumber || said.ccli || incoming.ccliNumber
  const title = said.title || incoming.title
  return {
    ...sheet,
    title,
    ccliNumber,
    chordproText,
    origin: originOfChart(incoming.source, chordproText),
    existing: await findInLibrary(db, ccliNumber, title, chordproText),
  }
}
