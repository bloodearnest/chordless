/**
 * What the speed test says (docs/SPEED_TEST.md): plain text, to be read by a person at the other end
 * and pasted into a message. The device's details are the ones the Contact page gives (contact.ts),
 * so that the Support ID, the version and the device are there as they are in any message to us.
 * The songs are said by their place in the setlist, not their titles. The words stay in code, for us
 * to read, as the Contact page's details do.
 */
import { type SupportInfo, supportDetails } from '../app/contact.ts'
import type { FrameSummary } from './measure.ts'
import type { SetlistRunOutcome, SongTiming } from './setlist-run.ts'

/** Said in the report if the way it is written changes, so that reports can be read by the version (3: a setlist of the person's) */
export const REPORT_VERSION = 3

/** Whether Low Power Mode is on: a page cannot see it, so the person says (it caps a screen at 30 fps) */
export type LowPower = 'on' | 'off' | 'unknown'

/** What is known of the device that the Contact page's details do not have */
export interface SpeedTestFacts {
  /** `navigator.hardwareConcurrency` */
  cores: number
  reducedMotion: boolean
  /** The page is under a service worker, as an installed or offline-ready app is */
  serviceWorker: boolean
  /** The theme the page was drawn in (a light page and a dark one are not drawn alike) */
  theme: 'light' | 'dark' | 'unknown'
}

/** The theme from the root's `color-scheme`, which the theme manager sets to the one in use */
function themeOf(colorScheme: string): SpeedTestFacts['theme'] {
  return colorScheme === 'light' || colorScheme === 'dark' ? colorScheme : 'unknown'
}

/** What this device says of itself that the speed test is read against */
export function deviceFacts(): SpeedTestFacts {
  return {
    cores: navigator.hardwareConcurrency,
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    serviceWorker: navigator.serviceWorker?.controller != null,
    theme: themeOf(getComputedStyle(document.documentElement).colorScheme),
  }
}

export interface ReportInput {
  info: SupportInfo
  facts: SpeedTestFacts
  /** What the person said of Low Power Mode */
  lowPower: LowPower
  outcome: SetlistRunOutcome
  /** What the person said of the device (the battery, other apps) */
  note: string
  when: Date
}

const ms = (value: number | null): string =>
  value === null ? 'none (page hidden)' : `${Math.round(value)} ms`

function frames(summary: FrameSummary): string {
  const percent = summary.frames ? Math.round((summary.long / summary.frames) * 100) : 0
  return `${summary.long} of ${summary.frames} frames long (${percent}%), worst ${ms(summary.worstMs)}, median ${ms(summary.medianMs)}, 95th ${ms(summary.p95Ms)}`
}

function songLine(song: SongTiming): string {
  return [
    `  Song ${song.index + 1}: ${song.charted ? `drawn after ${ms(song.drawMs)}, ${song.screens} screens tall` : `there after ${ms(song.drawMs)}, no chart`}.`,
    `Moving to it: ${frames(song.move)}.`,
    `Scrolling: ${frames(song.scroll)}.`,
    `Page: ${song.elements} elements, ${song.shadowRoots} shadow roots${song.heapMb === null ? '' : `, ${song.heapMb} MB of JavaScript`}.`,
    song.syncWrites ? `A sync wrote ${song.syncWrites} records meanwhile.` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

/** A pass in a line: its long frames and its worst one, to compare the first with the second */
function passLine(pass: number, songs: SongTiming[]): string {
  const long = songs.reduce((sum, song) => sum + song.move.long + song.scroll.long, 0)
  const all = songs.reduce((sum, song) => sum + song.move.frames + song.scroll.frames, 0)
  const worst = songs.reduce(
    (most, song) => Math.max(most, song.move.worstMs, song.scroll.worstMs),
    0
  )
  return `Pass ${pass}: ${long} of ${all} frames long, worst ${ms(worst)}.`
}

export function speedTestReport({
  info,
  facts,
  lowPower,
  outcome,
  note,
  when,
}: ReportInput): string {
  const lines = [
    `Chordless speed test (report version ${REPORT_VERSION})`,
    supportDetails(info),
    `Cores: ${facts.cores || 'not said'}, reduced motion: ${facts.reducedMotion ? 'on' : 'off'}, service worker: ${facts.serviceWorker ? 'yes' : 'no'}, theme: ${facts.theme}`,
    `Low Power Mode: ${lowPower === 'unknown' ? 'not said' : lowPower}`,
    `Run: ${when.toISOString()}, taking ${Math.round(outcome.durationMs / 1000)} s`,
    `A setlist of ${outcome.songs} songs, on the screen after ${ms(outcome.openMs)}, run through ${outcome.passes} times.`,
  ]
  const said = note.trim()
  if (said) lines.push(`Note: ${said}`)
  if (outcome.stopped) lines.push('Stopped before the end: these are the timings so far.')
  if (outcome.hidden) {
    lines.push(
      'The page was hidden while it ran (the screen locked or another app was in front): some of these numbers are wrong.'
    )
  }
  for (let pass = 1; pass <= outcome.passes; pass++) {
    const songs = outcome.results.filter(song => song.pass === pass)
    if (songs.length === 0) continue
    lines.push('', passLine(pass, songs), ...songs.map(songLine))
  }
  return lines.join('\n')
}
