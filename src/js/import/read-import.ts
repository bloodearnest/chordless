/**
 * Reading a song that has arrived to be imported (docs/IMPORT_WIZARD.md): its chart, its lead sheet, where it is from, and how it compares
 * with the library's. Nothing is written here, so that what an import would do can be looked at before it is done: `save-import.ts` does it.
 */

import {
  type ChordDifferences,
  chordDifferences,
  closestByWords,
} from '../chart/chord-differences.ts'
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
import { findSongsLike, otherNumber } from '../library/song-identity.ts'
import type { Score } from '../score/score.ts'
import { SAME_SONG } from './chart-differs.ts'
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
  /** It was read from a PDF, whose title may not be the library's: the song is looked for by its words too */
  fromPdf?: boolean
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
  /** It has neither the number nor the title of the one that has arrived, and was found by its words: whether it is the same song is for a person to say */
  byWords?: true
  /** For a chart that was read from a PDF: how its chords and words differ */
  differences?: ChordDifferences
}

/** All that is known of a song that has arrived, before any of it is saved */
export interface ReadSong {
  title: string
  ccliNumber: string | null
  /** The chart, with its melody's range in it where the lead sheet gave one */
  chordproText: string
  /** Where it is from: SongSelect for a download of its own, though it came as a file or as text */
  origin?: string
  /** It was read from a PDF, and how it differs from the library's chart is counted (`differences`) */
  fromPdf: boolean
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
 * The library's copy of a song, by CCLI number, or else title, or else its words, and how its ChordPro chart compares with the one that has arrived. Where the
 * library has several songs of the title, it is the one whose chart is closest
 */
async function findInLibrary(
  db: ChordlessDB,
  ccliNumber: string | null,
  title: string,
  chordproText: string,
  fromPdf: boolean
): Promise<ExistingSong | undefined> {
  const songs = await findSongsLike(ccliNumber, title, db)
  const byWords = !songs.length
  // (a PDF's own number may have been typed by anyone)
  if (byWords) songs.push(...(await songOfWords(db, chordproText, fromPdf ? null : ccliNumber)))
  const found = await Promise.all(songs.map(song => existingSong(db, song, chordproText)))
  const place = ({ comparison }: ExistingSong) => CLOSEST.indexOf(comparison.verdict)
  const [closest] = found.sort((a, b) => place(a) - place(b))
  if (!closest) return undefined
  return {
    ...closest,
    ...(byWords && { byWords }),
    ...(fromPdf && { differences: chordDifferences(closest.text, chordproText) }),
  }
}

/**
 * The library's song that has the words of a chart, whatever either is called: a leader's chart is often named by its first line. None, or one.
 * One with another CCLI number is another song, though they share words: a hymn, and a song made from it
 */
async function songOfWords(
  db: ChordlessDB,
  chordproText: string,
  ccliNumber: string | null
): Promise<SongRecord[]> {
  const songs = (await db.getAllSongs()).filter(
    song => song.isDefault && !otherNumber(song.ccliNumber, ccliNumber)
  )
  const texts = await Promise.all(
    songs.map(async of => ({ of, text: (await db.getChordPro(of.chordproFileId))?.content ?? '' }))
  )
  const closest = closestByWords(chordproText, texts)
  return closest && closest.share >= SAME_SONG ? [closest.of] : []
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

/** Whether the library has a song with its lead sheet, by its CCLI number or title: a chart of it that came as a PDF needs none then */
export async function hasWithSheet(
  { ccli, title }: { ccli: string | null; title: string },
  db: ChordlessDB
): Promise<boolean> {
  const [song] = await findSongsLike(ccli, title, db)
  return Boolean(song && (await pairOf(db, song)).sheet)
}

/** Read a song, and look for it in the library */
export async function readSong(incoming: SongToRead, db: ChordlessDB): Promise<ReadSong> {
  const { fromPdf = false } = incoming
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
    fromPdf,
    origin: originOfChart(incoming.source, chordproText),
    existing: await findInLibrary(db, ccliNumber, title, chordproText, fromPdf),
  }
}
