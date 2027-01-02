/**
 * Printing a setlist (docs/PRINTING.md): what each song prints as, taken from the page as it is now, and
 * the print itself. The page offers the choices (`printChoices`), the dialog asks for what it picks
 * (`buildPrintSongs`), and `printSongs` puts the paper in the page, waits until it is drawn, and prints.
 */
import type { PrintSong, SetlistPrint } from '../../components/setlist-print.ts'
import { callWorker } from '../account/worker-call.ts'
import { workerConnection } from '../account/worker-connection.ts'
import { licenceOfChart } from '../chart/ccli-licence.ts'
import { currentDisplayPreferences } from '../chart/display-preferences.ts'
import type { PitchId } from '../chart/instrument-pitch.ts'
import { orderLine, type ViewerEntry } from '../chart/structure-viewer.ts'
import { sungOrderOf } from '../chart/sung-order.ts'
import type { Tuning } from '../chart/tuning.ts'
import type { ChartCues } from '../cues/shown.ts'
import type { SectionState } from '../data-types.ts'
import type { Score } from '../score/score.ts'
import { barPlacements } from '../score/score-section.ts'
import { traced } from '../telemetry/telemetry.ts'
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
import { toSentSong } from './print-wire.ts'
import type { RuntimeSong } from './runtime-songs.ts'

/** What the printing asks of the page it is in */
export interface PrintHost {
  songs: RuntimeSong[]
  setlistName(): string
  /** The song's lead sheet and the key it is written in, or null if it has none */
  melodyOf(song: RuntimeSong): Promise<{ melody: Score; key: string } | null>
  /** The order the song is sung in, as the page lists it beside the song (or over its lead sheet) */
  structureOf(song: RuntimeSong, asSheet: boolean): ViewerEntry[]
  /** Whether the page shows the song as its lead sheet now */
  shownAsSheet(song: RuntimeSong): boolean
  /** The key to engrave the lead sheet in (the song's, for the instrument's pitch) */
  sheetKey(song: RuntimeSong, written: string): string
  capo(song: RuntimeSong): number
  tuning(): Tuning | null
  pitch(song: RuntimeSong): PitchId | null
  cues(songIndex: number): ChartCues | null
  /** The church's CCLI licence number, or '' */
  licence(): Promise<string>
  /** How the person has a part of a song on the page now, whether or not the leader's structure sings it */
  resolve(songIndex: number, sectionIndex: number): SectionState
}

/** A song the dialog offers, and whether it can print as its lead sheet */
export interface PrintChoice {
  songIndex: number
  title: string
  hasSheet: boolean
  /** The capo the page shows the song with (0 with the capo controls off): where it is above 0 the dialog offers chords with and without it */
  capo: number
  /** The leader's structure leaves out some of its sections: the dialog offers to leave them off the paper */
  notSung?: boolean
}

export async function printChoices(host: PrintHost): Promise<PrintChoice[]> {
  return Promise.all(
    host.songs.map(async song => {
      return {
        songIndex: song.songIndex,
        title: song.title,
        hasSheet: Boolean(await host.melodyOf(song)),
        capo: host.capo(song),
        notSung: Boolean(sungOrderOf(song)?.notSung.length),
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
    notSung = true,
  }: {
    /** Only these songs (by their place in the setlist); null: every song */
    songs?: number[] | null
    /** The chords as they are played with the capo, as on screen; off, the chords of the key, as written */
    useCapo?: boolean
    /** The sections the leader's structure does not sing are printed too, after the others, in case they are */
    notSung?: boolean
  } = {}
): Promise<PrintSong[]> {
  const licence = await host.licence()
  const chosen = host.songs.filter(song => !songs || songs.includes(song.songIndex))
  return Promise.all(
    chosen.map(async song => {
      const found = await host.melodyOf(song)
      const content = contents[song.songIndex] ?? DEFAULT_PRINT_CONTENT
      const asSheet = printsSheet(mode, content, {
        hasSheet: Boolean(found),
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
        parsed: song.parsed,
        order: sungOrderOf(song),
        notSung,
        structure: orderLine(host.structureOf(song, Boolean(asSheet && found))),
        capo,
        tuning: host.tuning(),
        pitch: host.pitch(song),
        cues: host.cues(song.songIndex),
        bars: barPlacements(found, song.parsed),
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

/** What a song's bar placements carry in place of its lead sheet where it is sent to the Worker, which draws charts only */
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
      path: '/api/v2/print/pdf',
      // (the Worker opens a browser and draws every page before it answers)
      limits: { answer: 2 * 60_000, whole: 5 * 60_000 },
      body: {
        mode: options.mode,
        blackAndWhite: options.blackAndWhite,
        landscape: (options.layout ?? DEFAULT_PRINT_LAYOUT).landscape,
        columns: (options.layout ?? DEFAULT_PRINT_LAYOUT).columns,
        setlistName: options.setlistName,
        display: currentDisplayPreferences(),
        songs: charts.map(song =>
          toSentSong({
            ...song,
            // (the bars each part is drawn in, and not the lead sheet they come from: a few kilobytes, and not a song's whole score)
            bars: song.bars && { ...song.bars, melody: NO_MELODY, measures: [] },
            states: states[song.songIndex],
          })
        ),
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
