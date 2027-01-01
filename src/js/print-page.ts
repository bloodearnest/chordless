/**
 * The page the Worker draws a PDF from (`src/print.html`, worker/src/print-pdf.ts): it has no songs of its own,
 * and is given them by `renderPrint`, which draws them as `<setlist-print>` does for a browser's print, and says
 * when every chart is drawn. The Worker then prints the page, with the print stylesheet, to a PDF.
 *
 * It is not for people: it needs a headless browser to call it, and shows nothing on a screen.
 */
import '../components/setlist-print.ts'
import { type DisplayPreferences, setDisplayPreferences } from './chart/display-preferences.ts'
import type { PrintMode } from './setlist/print-plan.ts'
import { fromSentSong, type SentPrintSong } from './setlist/print-wire.ts'

/** What the page is asked to draw (`PrintPayload` in the Worker checks the body that carries it) */
export interface PrintRequest {
  mode: PrintMode
  blackAndWhite: boolean
  landscape: boolean
  columns: 1 | 2
  setlistName: string
  /** How the person has chords shown */
  display: DisplayPreferences
  songs: SentPrintSong[]
}

declare global {
  interface Window {
    renderPrint(request: PrintRequest): Promise<void>
  }
}

window.renderPrint = async request => {
  setDisplayPreferences(request.display)
  const paper = document.createElement('setlist-print')
  paper.songs = request.songs.map(fromSentSong)
  paper.mode = request.mode
  paper.blackAndWhite = request.blackAndWhite
  paper.landscape = request.landscape
  paper.columns = request.columns
  paper.setlistName = request.setlistName
  document.querySelector('setlist-print')?.remove()
  document.body.append(paper)
  await paper.ready()
}
