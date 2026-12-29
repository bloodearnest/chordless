/**
 * The speed test in the app (docs/SPEED_TEST.md): the chosen setlist is opened on its own page, as the person would open
 * it, run through (setlist-run.ts) with a banner that says how far it has got, and the person is brought back to the
 * speed test page, which shows what it found. A touch or a key press anywhere stops it, and brings them back.
 *
 * The page is moved by its routes, replacing the history entry each time, so that what is left behind is the page the
 * test started on.
 */
import '../../components/speed-test-banner.ts'
import type { SupportInfo } from '../app/contact.ts'
import { goTo } from '../app/navigation.ts'
import { buildUrl } from '../app/router.ts'
import { deviceFacts, type LowPower, speedTestReport } from './report.ts'
import { runThroughSetlist, type SetlistRunOutcome } from './setlist-run.ts'
import { recordSpeedTest, recordSpeedTestFailure, type SpeedTestRun } from './telemetry.ts'

/** What a test that has ended leaves for the speed test page to show */
export interface FinishedTest {
  report: string
  outcome: SetlistRunOutcome | null
  /** The timings went with the usage reports */
  sent: boolean
  /** Why it could not finish, if it could not */
  failure: string | null
}

let finished: FinishedTest | null = null

/** The test that has ended, once: the page that shows it takes it */
export function takeFinishedTest(): FinishedTest | null {
  const taken = finished
  finished = null
  return taken
}

export interface SpeedTestRequest {
  setlistId: string
  lowPower: LowPower
  note: string
  info: SupportInfo
  passes?: number
  maxScrollMs?: number
  /** How long to wait for the setlist, or a song (tests make it short) */
  timeoutMs?: number
}

/** Where the app is, and how it moves: the app's own, or a test's */
export interface SpeedTestPlace {
  here(): string
  go(url: string): unknown
  /** The setlist page's elements, once it is shown */
  root(): ParentNode | null
}

/* v8 ignore start -- the app's own: tests/speed-test.playwright.ts runs the test on the real setlist page */
const appPlace: SpeedTestPlace = {
  here: () => location.pathname + location.search,
  go: url => goTo(url, { replace: true }),
  root: () => document.querySelector('setlist-view'),
}
/* v8 ignore stop */

/** Run the speed test on a setlist, and come back to where it was started */
export async function runSpeedTest(
  request: SpeedTestRequest,
  place: SpeedTestPlace = appPlace
): Promise<FinishedTest> {
  const facts = deviceFacts()
  const run: SpeedTestRun = { id: crypto.randomUUID(), lowPower: request.lowPower, facts }
  const back = place.here()
  const abort = new AbortController()
  const stop = () => abort.abort()
  // (capturing, so that nothing on the page keeps it from being heard)
  window.addEventListener('pointerdown', stop, { capture: true })
  window.addEventListener('keydown', stop, { capture: true })
  const banner = document.createElement('speed-test-banner')
  document.body.append(banner)
  const songUrl = (songIndex: number) =>
    buildUrl({ name: 'setlist', setlistId: request.setlistId, songIndex })
  const when = new Date()
  let result: FinishedTest
  try {
    await place.go(songUrl(-1))
    const outcome = await runThroughSetlist(
      { open: index => place.go(songUrl(index)), root: place.root },
      {
        signal: abort.signal,
        passes: request.passes,
        maxScrollMs: request.maxScrollMs,
        timeoutMs: request.timeoutMs,
        onProgress: progress => {
          banner.progress = progress
        },
      }
    )
    result = {
      report: speedTestReport({
        info: request.info,
        facts,
        lowPower: request.lowPower,
        outcome,
        note: request.note,
        when,
      }),
      outcome,
      sent: recordSpeedTest(outcome, run),
      failure: null,
    }
  } catch (error) {
    result = {
      report: '',
      outcome: null,
      sent: recordSpeedTestFailure(error, run),
      failure: error instanceof Error ? error.message : String(error),
    }
  } finally {
    window.removeEventListener('pointerdown', stop, { capture: true })
    window.removeEventListener('keydown', stop, { capture: true })
    banner.remove()
  }
  // (left for the page that is come back to)
  finished = result
  await place.go(back)
  return result
}
