/**
 * What the speed test sends to Honeycomb (src/js/speed-test/telemetry.ts, docs/SPEED_TEST.md): a span
 * for each song of each pass, only while usage reports are on, and nothing a person typed or a song's title.
 */
import { expect } from '@open-wc/testing'
import { trace } from '@opentelemetry/api'
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace'
import { setTelemetryPreference } from '../src/js/settings/preferences.ts'
import type { SetlistRunOutcome, SongTiming } from '../src/js/speed-test/setlist-run.ts'
import {
  recordSpeedTest,
  recordSpeedTestFailure,
  type SpeedTestRun,
} from '../src/js/speed-test/telemetry.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const exporter = new InMemorySpanExporter()

beforeEach(() => {
  localStorage.clear()
  trace.disable()
  exporter.reset()
  trace.setGlobalTracerProvider(
    new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] })
  )
})

afterEach(() => {
  trace.disable()
  localStorage.clear()
})

const frames = (long: number) => ({
  frames: 120,
  long,
  worstMs: 210.4,
  medianMs: 16.7,
  p95Ms: 83.3,
})

const song = (overrides: Partial<SongTiming> = {}): SongTiming => ({
  pass: 1,
  index: 0,
  charted: true,
  drawMs: 140.4,
  move: frames(1),
  scroll: frames(12),
  screens: 3.2,
  syncWrites: 0,
  elements: 5200,
  shadowRoots: 22,
  heapMb: null,
  ...overrides,
})

const outcome = (results: SongTiming[], overrides: Partial<SetlistRunOutcome> = {}) => ({
  songs: 16,
  passes: 2,
  openMs: 480.6,
  results,
  stopped: false,
  hidden: false,
  durationMs: 48_400,
  ...overrides,
})

const run: SpeedTestRun = {
  id: 'run-1',
  lowPower: 'on',
  facts: { cores: 6, reducedMotion: false, serviceWorker: true, theme: 'light' },
}

const spans = () => exporter.getFinishedSpans()

describe('sending a speed test', () => {
  it('makes a span for each song of each pass, with the same attribute names on each', () => {
    setTelemetryPreference(true)
    const sent = recordSpeedTest(
      outcome([song(), song({ pass: 2, index: 3, heapMb: 48, syncWrites: 316, charted: false })]),
      run
    )
    expect(sent).to.equal(true)
    const [first, second] = spans()
    expect(first?.name).to.equal('chordless.speedtest.song')
    expect(first?.attributes).to.deep.include({
      'chordless.speedtest.id': 'run-1',
      'chordless.speedtest.outcome': 'ok',
      'chordless.speedtest.report_version': 3,
      'chordless.speedtest.songs': 16,
      'chordless.speedtest.passes': 2,
      'chordless.speedtest.pass': 1,
      'chordless.speedtest.song_index': 0,
      'chordless.speedtest.order': 0,
      'chordless.speedtest.charted': true,
      'chordless.speedtest.draw_ms': 140,
      'chordless.speedtest.open_ms': 481,
      'chordless.speedtest.move_frames': 120,
      'chordless.speedtest.move_long_frames': 1,
      'chordless.speedtest.scroll_long_frames': 12,
      'chordless.speedtest.scroll_worst_ms': 210,
      'chordless.speedtest.scroll_median_ms': 17,
      'chordless.speedtest.scroll_p95_ms': 83,
      'chordless.speedtest.screens': 3.2,
      'chordless.speedtest.sync_writes': 0,
      'chordless.speedtest.elements': 5200,
      'chordless.speedtest.shadow_roots': 22,
      'chordless.speedtest.hidden': false,
      'chordless.speedtest.stopped': false,
      'chordless.speedtest.total_ms': 48400,
      'chordless.speedtest.cores': 6,
      'chordless.speedtest.reduced_motion': false,
      'chordless.speedtest.controlled': true,
      'chordless.speedtest.low_power': 'on',
      'chordless.speedtest.theme': 'light',
    })
    expect(first?.attributes).to.not.have.property('chordless.speedtest.heap_mb')
    expect(second?.attributes).to.deep.include({
      'chordless.speedtest.pass': 2,
      'chordless.speedtest.song_index': 3,
      'chordless.speedtest.order': 1,
      'chordless.speedtest.heap_mb': 48,
      'chordless.speedtest.sync_writes': 316,
      'chordless.speedtest.charted': false,
    })
    expect(Object.keys(second?.attributes ?? {}).sort()).to.deep.equal(
      [...Object.keys(first?.attributes ?? {}), 'chordless.speedtest.heap_mb'].sort()
    )
  })

  it('leaves out a time that did not come, as the page’s own measures do, and says if it was hidden or stopped', () => {
    setTelemetryPreference(true)
    recordSpeedTest(
      outcome([song({ drawMs: null })], { openMs: null, hidden: true, stopped: true }),
      run
    )
    const attributes = spans()[0]?.attributes
    expect(attributes).to.not.have.property('chordless.speedtest.draw_ms')
    expect(attributes).to.not.have.property('chordless.speedtest.open_ms')
    expect(attributes).to.include({
      'chordless.speedtest.hidden': true,
      'chordless.speedtest.stopped': true,
    })
  })

  it('sends nothing, and says so, while usage reports are off', () => {
    setTelemetryPreference(false)
    expect(recordSpeedTest(outcome([song()]), run)).to.equal(false)
    expect(recordSpeedTestFailure(new Error('no'), run)).to.equal(false)
    expect(spans()).to.have.length(0)
  })

  it('has nothing of anyone’s in it: no note, no title, no lyric', () => {
    setTelemetryPreference(true)
    recordSpeedTest(outcome([song()]), run)
    // (what is sent, not what it is called: the names all say chordless)
    const text = JSON.stringify(spans().map(span => Object.values(span.attributes)))
    expect(text).to.not.match(/note|title|lyric|chord/i)
  })
})

describe('sending that a speed test could not finish', () => {
  it('sends the error as the app’s other errors are: its class and message', () => {
    setTelemetryPreference(true)
    expect(recordSpeedTestFailure(new TypeError('x is not a function'), run)).to.equal(true)
    const [span] = spans()
    expect(span?.name).to.equal('chordless.speedtest.run')
    expect(span?.attributes).to.include({
      'chordless.speedtest.id': 'run-1',
      'chordless.speedtest.outcome': 'error',
      'chordless.error': true,
      'chordless.speedtest.error': 'TypeError',
      'chordless.speedtest.error_message': 'x is not a function',
      'chordless.speedtest.theme': 'light',
    })
  })

  it('says what a thing that is not an error was', () => {
    setTelemetryPreference(true)
    recordSpeedTestFailure('plain words', run)
    expect(spans()[0]?.attributes).to.include({
      'chordless.speedtest.error': 'Error',
      'chordless.speedtest.error_message': 'plain words',
    })
  })
})
