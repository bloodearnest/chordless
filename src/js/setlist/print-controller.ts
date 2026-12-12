/**
 * Printing a setlist (docs/PRINTING.md): what each song prints as, taken from the page as it is now, and
 * the print itself. The page offers the choices (`printChoices`), the dialog asks for what it picks
 * (`buildPrintSongs`), and `printSongs` puts the paper in the page, waits until it is drawn, and prints.
 */
import type { PrintSong, SetlistPrint } from '../../components/setlist-print.ts'
import type { SongSection } from '../../components/song-section.ts'
import type { ChartAnnotations } from '../annotations/shown.ts'
import { licenceOfChart } from '../ccli-licence.ts'
import type { SectionState } from '../data-types.ts'
import { type StoredDetection, sectionShowsSheet } from '../detection-gate.ts'
import type { PitchId } from '../instrument-pitch.ts'
import type { Score } from '../score.ts'
import { songCues } from '../score-section.ts'
import type { Tuning } from '../tuning.ts'
import {
  DEFAULT_PRINT_CONTENT,
  type PrintContent,
  type PrintMode,
  printAuthor,
  printMeta,
  printNotice,
  printsSheet,
} from './print-plan.ts'
import type { RuntimeSong } from './runtime-songs.ts'

/** What the printing asks of the page it is in */
export interface PrintHost {
  songs: RuntimeSong[]
  setlistName(): string
  /** The song's lead sheet and the key it is written in, or null if it has none */
  melodyOf(song: RuntimeSong): Promise<{ melody: Score; key: string } | null>
  /** Whether the page shows the song as its lead sheet now */
  shownAsSheet(song: RuntimeSong): boolean
  /** The key to engrave the lead sheet in (the song's, for the instrument's pitch) */
  sheetKey(song: RuntimeSong, written: string): string
  capo(song: RuntimeSong): number
  tuning(): Tuning | null
  pitch(song: RuntimeSong): PitchId | null
  annotations(songIndex: number): ChartAnnotations | null
  /** The church's CCLI licence number, or '' */
  licence(): Promise<string>
  /** How the page shows a part of a song now */
  resolve(songIndex: number, sectionIndex: number, section: SongSection): SectionState
}

/** A song the dialog offers, and whether it can print as its lead sheet */
export interface PrintChoice {
  songIndex: number
  title: string
  hasSheet: boolean
}

export async function printChoices(host: PrintHost): Promise<PrintChoice[]> {
  return Promise.all(
    host.songs.map(async song => ({
      songIndex: song.songIndex,
      title: song.title,
      hasSheet: Boolean(await host.melodyOf(song)),
    }))
  )
}

/**
 * Each song as it is printed. `contents` is what each song prints as in `everything` mode, by its
 * place in the setlist (a song with none given is printed as both, words and chords).
 */
export async function buildPrintSongs(
  host: PrintHost,
  mode: PrintMode,
  contents: Record<number, PrintContent>
): Promise<PrintSong[]> {
  const licence = await host.licence()
  return Promise.all(
    host.songs.map(async song => {
      const found = await host.melodyOf(song)
      const content = contents[song.songIndex] ?? DEFAULT_PRINT_CONTENT
      const asSheet = printsSheet(mode, content, {
        hasSheet: Boolean(found),
        shownAsSheet: host.shownAsSheet(song),
      })
      const detection = song.detection as StoredDetection
      return {
        songIndex: song.songIndex,
        title: song.title,
        author: printAuthor(song.parsed.metadata, song._canonicalSong?.author),
        meta: printMeta({
          key: song.currentKey,
          tempo: song.currentBPM,
          time: song.metadata.timeSignature,
          capo: host.capo(song),
        }),
        parsed: song.parsed,
        capo: host.capo(song),
        tuning: host.tuning(),
        pitch: host.pitch(song),
        annotations: host.annotations(song.songIndex),
        cues: songCues(found, song.parsed, label => sectionShowsSheet(detection, label)),
        content,
        sheet:
          asSheet && found
            ? {
                ...found,
                songKey: host.sheetKey(song, found.key),
              }
            : null,
        notice: printNotice(
          {
            metadata: {
              ...song.parsed.metadata,
              copyright: song.parsed.metadata.copyright ?? song._canonicalSong?.metadata.copyright,
              ccliTrailer:
                song.parsed.metadata.ccliTrailer ?? song._canonicalSong?.metadata.ccliTrailer,
            },
            ccliNumber: song.ccliNumber ?? song._canonicalSong?.ccliNumber,
          },
          licence || licenceOfChart(song.sourceText)
        ),
      }
    })
  )
}

/**
 * Put the songs on paper and open the browser's print window, where the person picks a printer or "Save as
 * PDF". The paper is taken out of the page when printing ends (or, where a browser does not say so, when the
 * next print starts).
 */
export async function printSongs(
  songs: PrintSong[],
  options: {
    mode: PrintMode
    blackAndWhite?: boolean
    setlistName: string
    resolve: PrintHost['resolve']
  }
): Promise<void> {
  for (const old of document.querySelectorAll('setlist-print')) old.remove()
  await import('../../components/setlist-print.ts')
  const paper: SetlistPrint = document.createElement('setlist-print')
  paper.songs = songs
  paper.mode = options.mode
  paper.blackAndWhite = options.blackAndWhite ?? false
  paper.setlistName = options.setlistName
  paper.resolve = options.resolve
  document.body.append(paper)
  try {
    await paper.ready()
  } catch (error) {
    paper.remove()
    throw error
  }
  window.addEventListener('afterprint', () => paper.remove(), { once: true })
  try {
    window.print()
  } catch (error) {
    paper.remove()
    throw error
  }
}
