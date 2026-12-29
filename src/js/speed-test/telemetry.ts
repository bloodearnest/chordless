/**
 * What the speed test sends to Honeycomb (docs/SPEED_TEST.md, docs/OBSERVABILITY.md): a span for each song of each pass,
 * with the numbers as attributes, so that "which songs are slow on that iPad, and do they get slower?" is a query. It
 * goes with the app's other usage reports, by the same switch: with reports off nothing is sent, and the page says so.
 * The device's own id, its browser, screen and the rest are on every span already (baseline.ts). A song is its place in
 * the setlist: no title or chart is sent, and what the person wrote in the note is not, as it could say anything.
 */
import { getTelemetryPreference } from '../settings/preferences.ts'
import { recordSpan } from '../telemetry/telemetry.ts'
import type { FrameSummary } from './measure.ts'
import type { LowPower, SpeedTestFacts } from './report.ts'
import { REPORT_VERSION } from './report.ts'
import type { SetlistRunOutcome, SongTiming } from './setlist-run.ts'

const PREFIX = 'chordless.speedtest.'

/** What one test is: its id (shared by its spans, so that they are found together) and what is said of the device */
export interface SpeedTestRun {
  id: string
  lowPower: LowPower
  facts: SpeedTestFacts
}

const round = (value: number): number => Math.round(value)

const framesOf = (name: string, summary: FrameSummary) => ({
  [`${PREFIX}${name}_frames`]: summary.frames,
  [`${PREFIX}${name}_long_frames`]: summary.long,
  [`${PREFIX}${name}_worst_ms`]: round(summary.worstMs),
  [`${PREFIX}${name}_median_ms`]: round(summary.medianMs),
  [`${PREFIX}${name}_p95_ms`]: round(summary.p95Ms),
})

function songAttributes(
  song: SongTiming,
  order: number,
  outcome: SetlistRunOutcome,
  run: SpeedTestRun
) {
  return {
    [`${PREFIX}id`]: run.id,
    [`${PREFIX}outcome`]: 'ok',
    [`${PREFIX}report_version`]: REPORT_VERSION,
    [`${PREFIX}songs`]: outcome.songs,
    [`${PREFIX}passes`]: outcome.passes,
    [`${PREFIX}pass`]: song.pass,
    [`${PREFIX}song_index`]: song.index,
    // (the place in the run: a page that has been running longer, or a device that has got hot, is slower later)
    [`${PREFIX}order`]: order,
    [`${PREFIX}charted`]: song.charted,
    // (left off when no frame came, as the setlist's own are: a hidden page)
    ...(song.drawMs === null ? {} : { [`${PREFIX}draw_ms`]: round(song.drawMs) }),
    ...(outcome.openMs === null ? {} : { [`${PREFIX}open_ms`]: round(outcome.openMs) }),
    ...framesOf('move', song.move),
    ...framesOf('scroll', song.scroll),
    [`${PREFIX}screens`]: song.screens,
    [`${PREFIX}sync_writes`]: song.syncWrites,
    [`${PREFIX}elements`]: song.elements,
    [`${PREFIX}shadow_roots`]: song.shadowRoots,
    ...(song.heapMb === null ? {} : { [`${PREFIX}heap_mb`]: song.heapMb }),
    [`${PREFIX}hidden`]: outcome.hidden,
    [`${PREFIX}stopped`]: outcome.stopped,
    [`${PREFIX}total_ms`]: round(outcome.durationMs),
    [`${PREFIX}cores`]: run.facts.cores,
    [`${PREFIX}reduced_motion`]: run.facts.reducedMotion,
    [`${PREFIX}controlled`]: run.facts.serviceWorker,
    [`${PREFIX}low_power`]: run.lowPower,
    [`${PREFIX}theme`]: run.facts.theme,
  }
}

/**
 * Send a finished test: a span for each song of each pass. Says whether it was sent, which is whether reports are on
 * (the person is told, so that they can send the results another way if they are not).
 */
export function recordSpeedTest(outcome: SetlistRunOutcome, run: SpeedTestRun): boolean {
  if (!getTelemetryPreference()) return false
  outcome.results.forEach((song, order) => {
    recordSpan(`${PREFIX}song`, songAttributes(song, order, outcome, run))
  })
  return true
}

/** Send that a test could not finish, and the error's class and message, as the app's other errors are */
export function recordSpeedTestFailure(error: unknown, run: SpeedTestRun): boolean {
  if (!getTelemetryPreference()) return false
  recordSpan(`${PREFIX}run`, {
    [`${PREFIX}id`]: run.id,
    [`${PREFIX}outcome`]: 'error',
    [`${PREFIX}report_version`]: REPORT_VERSION,
    [`${PREFIX}cores`]: run.facts.cores,
    [`${PREFIX}low_power`]: run.lowPower,
    [`${PREFIX}theme`]: run.facts.theme,
    'chordless.error': true,
    [`${PREFIX}error`]: error instanceof Error ? error.name : 'Error',
    [`${PREFIX}error_message`]: error instanceof Error ? error.message : String(error),
  })
  return true
}
