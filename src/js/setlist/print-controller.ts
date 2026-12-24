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
import { currentDisplayPreferences } from '../display-preferences.ts'
import type { PitchId } from '../instrument-pitch.ts'
import { getStructureViewer } from '../preferences.ts'
import type { Score } from '../score.ts'
import { cuesOf } from '../score-shown.ts'
import { runsFor, shortSummaryOf } from '../song-structures.ts'
import { traced } from '../telemetry/telemetry.ts'
import type { Tuning } from '../tuning.ts'
import { callWorker } from '../worker-call.ts'
import { workerConnection } from '../worker-connection.ts'
import {
  DEFAULT_PRINT_CONTENT,
  DEFAULT_PRINT_LAYOUT,
  type PrintContent,
  type PrintLayout,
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
  /** Whether the song is sung in another order than its lead sheet's, so that it is not printed as the sheet */
  sheetOff(song: RuntimeSong): boolean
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
  /** It has a lead sheet, but is sung in another order than the sheet's, and so cannot print as it */
  otherOrder?: boolean
  /** The capo the page shows the song with (0 with the capo controls off): where it is above 0 the dialog offers chords with and without it */
  capo: number
}

export async function printChoices(host: PrintHost): Promise<PrintChoice[]> {
  return Promise.all(
    host.songs.map(async song => {
      const found = Boolean(await host.melodyOf(song))
      const otherOrder = found && host.sheetOff(song)
      return {
        songIndex: song.songIndex,
        title: song.title,
        hasSheet: found && !otherOrder,
        otherOrder,
        capo: host.capo(song),
      }
    })
  )
}

/**
 * Each song as it is printed. `contents` is what each song prints as in `everything` mode, by its
 * place in the setlist (a song with none given is printed as both, words and chords).
 */
export async function buildPrintSongs(
  host: PrintHost,
  mode: PrintMode,
  contents: Record<number, PrintContent>,
  {
    songs = null,
    useCapo = true,
  }: {
    /** Only these songs (by their place in the setlist); null: every song */
    songs?: number[] | null
    /** The chords as they are played with the capo, as on screen; off, the chords of the key, as written */
    useCapo?: boolean
  } = {}
): Promise<PrintSong[]> {
  const licence = await host.licence()
  const chosen = host.songs.filter(song => !songs || songs.includes(song.songIndex))
  return Promise.all(
    chosen.map(async song => {
      const found = await host.melodyOf(song)
      const content = contents[song.songIndex] ?? DEFAULT_PRINT_CONTENT
      const asSheet = printsSheet(mode, content, {
        hasSheet: Boolean(found) && !host.sheetOff(song),
        shownAsSheet: host.shownAsSheet(song),
      })
      const author = printAuthor(song.parsed.metadata, song._canonicalSong?.author)
      const capo = useCapo ? host.capo(song) : 0
      return {
        songIndex: song.songIndex,
        // (its place in the whole setlist, whichever songs are printed: "song 5 of 7")
        position: song.songIndex + 1,
        of: host.songs.length,
        title: song.title,
        author,
        meta: printMeta({
          key: song.currentKey,
          tempo: song.currentBPM,
          time: song.metadata.timeSignature,
          capo,
        }),
        // (as the page draws it, in the structure a leader set for it)
        parsed: song.drawn?.parsed ?? song.parsed,
        order: song.drawn?.order ?? null,
        // (the order it is sung in, where each section is there once)
        structure:
          song.drawn && getStructureViewer()
            ? shortSummaryOf(runsFor(song.drawn.steps, song.form))
            : '',
        capo,
        tuning: host.tuning(),
        pitch: host.pitch(song),
        annotations: host.annotations(song.songIndex),
        cues: cuesOf(found, song.parsed, song.drawn),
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
          licence || licenceOfChart(song.sourceText),
          author
        ),
      }
    })
  )
}

/**
 * A PDF of the songs, made by the Worker (worker/src/print-pdf.ts) for a device that cannot print: the paper is drawn
 * here first (the parts in the state they are printed in need the page's own rules), and what is drawn, as data, is sent.
 * A lead sheet is not sent: a song that was to be printed as one is its chart. Needs a connection and a session.
 */
export function makePdf(
  songs: PrintSong[],
  options: {
    mode: PrintMode
    blackAndWhite: boolean
    layout?: PrintLayout
    setlistName: string
    resolve: PrintHost['resolve']
  }
): Promise<Blob> {
  return traced(
    'chordless.print.pdf',
    {
      'chordless.print.songs': songs.length,
      'chordless.print.mode': options.mode,
      'chordless.print.black_and_white': options.blackAndWhite,
      'chordless.print.landscape': (options.layout ?? DEFAULT_PRINT_LAYOUT).landscape,
      'chordless.print.columns': (options.layout ?? DEFAULT_PRINT_LAYOUT).columns,
    },
    async span => {
      const pdf = await makePdfNow(songs, options)
      span.setAttribute('chordless.print.pdf_bytes', pdf.size)
      return pdf
    }
  )
}

/** What a song's cues carry in place of its lead sheet where it is sent to the Worker, which draws charts only */
const NO_MELODY = { title: null, notice: [], measures: [] }

async function makePdfNow(
  songs: PrintSong[],
  options: {
    mode: PrintMode
    blackAndWhite: boolean
    layout?: PrintLayout
    setlistName: string
    resolve: PrintHost['resolve']
  }
): Promise<Blob> {
  const charts = songs.map(song => ({
    ...song,
    sheet: null,
    content: song.content === 'sheet' ? ('both' as const) : song.content,
  }))
  await import('../../components/setlist-print.ts')
  const paper: SetlistPrint = document.createElement('setlist-print')
  paper.songs = charts
  paper.mode = options.mode
  paper.resolve = options.resolve
  document.body.append(paper)
  let states: ReturnType<SetlistPrint['collectStates']>
  try {
    await paper.ready()
    states = paper.collectStates()
  } finally {
    paper.remove()
  }
  const response = await callWorker(
    {
      method: 'POST',
      path: '/api/print/pdf',
      body: {
        mode: options.mode,
        blackAndWhite: options.blackAndWhite,
        landscape: (options.layout ?? DEFAULT_PRINT_LAYOUT).landscape,
        columns: (options.layout ?? DEFAULT_PRINT_LAYOUT).columns,
        setlistName: options.setlistName,
        display: currentDisplayPreferences(),
        songs: charts.map(song => ({
          ...song,
          // (the bars each part is drawn in, and not the lead sheet they come from: a few kilobytes, and not a song's whole score)
          cues: song.cues && { ...song.cues, melody: NO_MELODY, measures: [] },
          states: states[song.songIndex],
        })),
      },
    },
    workerConnection()
  )
  return response.blob()
}

/**
 * Hand a PDF to the device's share sheet (Print, Save to Files, AirPrint), which has to be asked for by a tap just before:
 * a person who closes the sheet is no error. Where there is no share sheet the PDF is opened, for the viewer to print or save.
 */
export async function sharePdf(pdf: Blob, name: string): Promise<void> {
  const file = new File([pdf], `${name}.pdf`, { type: 'application/pdf' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name })
    } catch (error) {
      if ((error as { name?: string }).name !== 'AbortError') throw error
    }
    return
  }
  window.open(URL.createObjectURL(pdf), '_blank')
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
    layout?: PrintLayout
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
  paper.landscape = (options.layout ?? DEFAULT_PRINT_LAYOUT).landscape
  paper.columns = (options.layout ?? DEFAULT_PRINT_LAYOUT).columns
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
