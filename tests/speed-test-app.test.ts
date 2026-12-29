/**
 * The speed test in the app (src/js/speed-test/setlist-run-app.ts, docs/SPEED_TEST.md): it opens the setlist by its
 * routes, runs through it with a banner, stops at a touch, and comes back to where it was with what it found.
 */
import { expect } from '@open-wc/testing'
import { trace } from '@opentelemetry/api'
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace'
import { matchRoute } from '../src/js/app/router.ts'
import { setTelemetryPreference } from '../src/js/settings/preferences.ts'
import {
  runSpeedTest,
  type SpeedTestPlace,
  type SpeedTestRequest,
  takeFinishedTest,
} from '../src/js/speed-test/setlist-run-app.ts'
import { deviceDetails } from '../src/js/telemetry/device.ts'
import { fakeSetlistPage } from './fake-setlist-page.ts'
import { suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const exporter = new InMemorySpanExporter()

const request: SpeedTestRequest = {
  setlistId: 'set-1',
  lowPower: 'off',
  note: 'the battery is low',
  info: {
    supportId: '6144007e',
    version: 'v1',
    device: deviceDetails(),
    online: true,
    userAgent: 'test',
  },
  passes: 1,
  maxScrollMs: 40,
}

/** The app as the test moves it: a setlist page, opened at a song by its route */
function app(songs: number, { show = true } = {}) {
  const setlist = fakeSetlistPage(songs)
  const visited: string[] = []
  const place: SpeedTestPlace & { visited: string[] } = {
    visited,
    here: () => '/speed-test',
    go(url: string) {
      visited.push(url)
      const route = matchRoute(url)
      if (route.name === 'setlist' && route.songIndex >= 0) setlist.page.open(route.songIndex)
    },
    root: () => (show ? setlist.root : null),
  }
  return place
}

describe('the speed test in the app', () => {
  beforeEach(() => {
    localStorage.clear()
    setTelemetryPreference(true)
    trace.disable()
    exporter.reset()
    trace.setGlobalTracerProvider(
      new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] })
    )
    takeFinishedTest()
  })

  afterEach(() => {
    trace.disable()
  })

  it('opens the setlist, runs through it, and comes back with what it found, sent and in a report', async function () {
    this.timeout(20000)
    const place = app(2)
    const running = runSpeedTest(request, place)
    await waitUntil(() => document.querySelector('speed-test-banner'), 'no banner')
    const finished = await running
    expect(place.visited).to.deep.equal([
      '/setlist/set-1',
      '/setlist/set-1/song/0',
      '/setlist/set-1/song/1',
      '/speed-test',
    ])
    expect(document.querySelector('speed-test-banner')).to.equal(null)
    expect(finished.failure).to.equal(null)
    expect(finished.sent).to.equal(true)
    expect(finished.outcome?.results).to.have.length(2)
    expect(finished.report).to.contain('A setlist of 2 songs')
    expect(finished.report).to.contain('Note: the battery is low')
    expect(finished.report).to.contain('Low Power Mode: off')
    const spans = exporter
      .getFinishedSpans()
      .filter(span => span.name === 'chordless.speedtest.song')
    expect(spans).to.have.length(2)
    // (left for the page that is come back to, once)
    expect(takeFinishedTest()).to.equal(finished)
    expect(takeFinishedTest()).to.equal(null)
  })

  it('says how far it has got on the banner', async function () {
    this.timeout(20000)
    const running = runSpeedTest(request, app(2))
    await waitUntil(
      () =>
        document
          .querySelector('speed-test-banner')
          ?.shadowRoot?.textContent?.includes('song 1 of 2'),
      'no progress on the banner'
    )
    expect(document.querySelector('speed-test-banner')?.shadowRoot?.textContent).to.contain(
      'Touch the screen to stop.'
    )
    await running
  })

  it('stops at a touch, or a key, and comes back', async function () {
    this.timeout(20000)
    for (const event of [new PointerEvent('pointerdown'), new KeyboardEvent('keydown')]) {
      const place = app(3)
      const running = runSpeedTest({ ...request, passes: 2 }, place)
      await waitUntil(() => document.querySelector('speed-test-banner'), 'no banner')
      document.body.dispatchEvent(event)
      const finished = await running
      expect(finished.outcome?.stopped, event.type).to.equal(true)
      expect(finished.report).to.contain('Stopped before the end')
      expect(place.visited.at(-1)).to.equal('/speed-test')
    }
    // (and a touch after it has ended stops nothing)
    document.body.dispatchEvent(new PointerEvent('pointerdown'))
  })

  it('comes back and says why when it could not run, and sends that it could not', async function () {
    this.timeout(20000)
    const place = app(1, { show: false })
    const finished = await runSpeedTest({ ...request, timeoutMs: 50 }, place)
    expect(finished.failure).to.contain('did not show')
    expect(finished.outcome).to.equal(null)
    expect(finished.report).to.equal('')
    expect(place.visited.at(-1)).to.equal('/speed-test')
    expect(document.querySelector('speed-test-banner')).to.equal(null)
    const [span] = exporter.getFinishedSpans()
    expect(span?.attributes['chordless.speedtest.outcome']).to.equal('error')
  })

  it('says a thing that is not an error that stopped it', async () => {
    const place: SpeedTestPlace = {
      ...app(1),
      go(url) {
        if (url !== '/speed-test') throw 'plain words'
      },
    }
    const finished = await runSpeedTest(request, place)
    expect(finished.failure).to.equal('plain words')
  })
})
