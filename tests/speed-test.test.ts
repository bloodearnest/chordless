/** The speed test (docs/SPEED_TEST.md): what it measures, the run through a setlist, and the report it makes */
import { expect } from '@open-wc/testing'
import '../src/components/song-display.ts'
import { DataChangeEvent } from '../src/js/data-changes.ts'
import {
  countTree,
  recordFrames,
  scrollDown,
  settle,
  summariseFrames,
} from '../src/js/speed-test/measure.ts'
import { deviceFacts, speedTestReport } from '../src/js/speed-test/report.ts'
import {
  type Progress,
  runThroughSetlist,
  type SetlistRunOutcome,
  type SongTiming,
} from '../src/js/speed-test/setlist-run.ts'
import type { DeviceDetails } from '../src/js/telemetry/device.ts'
import { chart, fakeSetlistPage } from './fake-setlist-page.ts'

const { describe, it, afterEach } = window

/** Somewhere to draw, on the screen and scrolling, as the page has */
function makeStage(): HTMLElement {
  const stage = document.createElement('div')
  stage.style.cssText = 'height: 300px; overflow-y: auto; width: 600px'
  document.body.append(stage)
  return stage
}

const stages: HTMLElement[] = []
function stage(): HTMLElement {
  const made = makeStage()
  stages.push(made)
  return made
}
afterEach(() => {
  for (const made of stages.splice(0)) made.remove()
})

describe('summariseFrames', () => {
  it('says nothing of no frames', () => {
    expect(summariseFrames([])).to.deep.equal({
      frames: 0,
      long: 0,
      worstMs: 0,
      medianMs: 0,
      p95Ms: 0,
    })
  })

  it('counts the long frames, as the page’s own report does (50 ms or more), and finds the middle and the tail', () => {
    const gaps = [16, 17, 16, 50, 16, 120, 17, 16, 18, 16]
    const summary = summariseFrames(gaps)
    expect(summary.frames).to.equal(10)
    expect(summary.long).to.equal(2)
    expect(summary.worstMs).to.equal(120)
    expect(summary.medianMs).to.equal(17)
    expect(summary.p95Ms).to.equal(120)
    // (the gaps are not changed: they may be used again)
    expect(gaps[0]).to.equal(16)
  })
})

describe('recordFrames', () => {
  it('notes the frames until it is stopped, and no more after', async () => {
    const frames = recordFrames()
    for (let i = 0; i < 4; i++) await new Promise(resolve => requestAnimationFrame(resolve))
    const summary = frames.stop()
    expect(summary.frames).to.be.greaterThan(0)
    await new Promise(resolve => requestAnimationFrame(resolve))
    expect(frames.stop().frames).to.equal(summary.frames)
  })
})

describe('countTree and settle', () => {
  it('count every element, and every shadow root and component inside the components; and wait for the sections', async () => {
    const root = stage()
    const song = document.createElement('song-display')
    song.parsed = chart('Counted')
    root.append(song)
    await settle(root)
    const count = countTree(root)
    // (a song-display and its four sections are components with shadow roots; the chords are part of the section's)
    expect(count.shadowRoots).to.equal(1 + 4)
    expect(count.components).to.equal(1 + 4)
    expect(count.elements).to.be.greaterThan(count.components)
    const section = song.shadowRoot?.querySelector('song-section')
    expect(section?.shadowRoot?.querySelectorAll('.chord-line')).to.have.length(6)
  })

  it('count a page with no components as it is', () => {
    const root = stage()
    root.append(document.createElement('div'))
    root.firstElementChild?.append(document.createElement('span'), document.createElement('span'))
    expect(countTree(root)).to.deep.equal({ elements: 3, shadowRoots: 0, components: 0 })
  })
})

describe('runThroughSetlist', () => {
  const run = (page: ReturnType<typeof fakeSetlistPage>['page'], options = {}) => {
    const seen: Progress[] = []
    return runThroughSetlist(page, {
      signal: new AbortController().signal,
      onProgress: progress => seen.push(progress),
      maxScrollMs: 60,
      ...options,
    }).then(outcome => ({ outcome, seen }))
  }

  it('moves to each song and scrolls it to its end, all of them twice, and leaves each at its top', async function () {
    this.timeout(20000)
    const setlist = fakeSetlistPage(3, { missing: [1] })
    const { outcome, seen } = await run(setlist.page)
    expect(outcome.songs).to.equal(3)
    expect(outcome.passes).to.equal(2)
    expect(outcome.stopped).to.equal(false)
    expect(outcome.openMs).to.be.a('number')
    expect(setlist.opened).to.deep.equal([0, 1, 2, 0, 1, 2])
    expect(outcome.results.map(song => [song.pass, song.index])).to.deep.equal([
      [1, 0],
      [1, 1],
      [1, 2],
      [2, 0],
      [2, 1],
      [2, 2],
    ])
    expect(seen.map(progress => [progress.pass, progress.index, progress.songs])).to.deep.equal([
      [1, 0, 3],
      [1, 1, 3],
      [1, 2, 3],
      [2, 0, 3],
      [2, 1, 3],
      [2, 2, 3],
    ])
    const [first, missing] = outcome.results as [SongTiming, SongTiming]
    expect(first.charted).to.equal(true)
    expect(first.drawMs).to.be.a('number')
    expect(first.screens).to.be.greaterThan(1)
    expect(first.scroll.frames).to.be.greaterThan(0)
    expect(first.elements).to.be.greaterThan(10)
    expect(first.shadowRoots).to.be.greaterThan(0)
    expect(missing.charted).to.equal(false)
    for (const section of setlist.root.querySelectorAll<HTMLElement>('[id^="song-"]'))
      expect(section.scrollTop, section.id).to.equal(0)
  })

  it('waits for a song that comes a moment after it is asked for: the row slides there, and its chart is drawn', async function () {
    this.timeout(20000)
    const setlist = fakeSetlistPage(2, { late: true })
    const { outcome } = await run(setlist.page, { passes: 1 })
    expect(outcome.results.map(song => song.charted)).to.deep.equal([true, true])
    expect(outcome.results[0]?.drawMs).to.be.at.least(40)
  })

  it('counts what a sync wrote while a song was timed, and not what was written here', async function () {
    this.timeout(20000)
    const setlist = fakeSetlistPage(1)
    const open = setlist.page.open
    setlist.page.open = (index: number) => {
      const change = { spaceId: 's', kind: 'song' as const, ids: ['a', 'b'], remote: false }
      window.dispatchEvent(new DataChangeEvent({ ...change, origin: 'sync' }))
      window.dispatchEvent(new DataChangeEvent({ ...change, ids: null, origin: 'sync' }))
      window.dispatchEvent(new DataChangeEvent({ ...change, origin: 'local' }))
      open(index)
    }
    const { outcome } = await run(setlist.page, { passes: 1 })
    expect(outcome.results[0]?.syncWrites).to.equal(3)
  })

  it('stops when told to, and says so', async function () {
    this.timeout(20000)
    const setlist = fakeSetlistPage(3)
    const abort = new AbortController()
    const outcome = await runThroughSetlist(setlist.page, {
      signal: abort.signal,
      maxScrollMs: 60,
      onProgress: progress => {
        if (progress.index === 1) abort.abort()
      },
    })
    expect(outcome.stopped).to.equal(true)
    expect(outcome.results.map(song => song.index)).to.deep.equal([0])
  })

  it('does not scroll a song when told to stop while it was moved to', async function () {
    this.timeout(20000)
    const setlist = fakeSetlistPage(2)
    const abort = new AbortController()
    const open = setlist.page.open
    setlist.page.open = (index: number) => {
      open(index)
      abort.abort()
    }
    const outcome = await runThroughSetlist(setlist.page, {
      signal: abort.signal,
      maxScrollMs: 60,
      onProgress: () => {},
    })
    expect(outcome.results).to.deep.equal([])
    expect(outcome.stopped).to.equal(true)
  })

  it('says the setlist page did not come, rather than waiting for ever', async () => {
    let error: unknown
    try {
      await runThroughSetlist(
        { open: () => {}, root: () => null },
        { signal: new AbortController().signal, onProgress: () => {}, timeoutMs: 50 }
      )
    } catch (caught) {
      error = caught
    }
    expect(String(error)).to.contain('did not show')
  })

  it('says the page was hidden when it was, and waits by the clock meanwhile', async () => {
    const hidden = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden')
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    try {
      let error: unknown
      try {
        await runThroughSetlist(
          {
            open: () => {},
            // (the page is hidden while the run waits for it: the run hears that it was)
            root: () => {
              document.dispatchEvent(new Event('visibilitychange'))
              return null
            },
          },
          { signal: new AbortController().signal, onProgress: () => {}, timeoutMs: 150 }
        )
      } catch (caught) {
        error = caught
      }
      expect(String(error)).to.contain('did not show')
    } finally {
      delete (document as { hidden?: boolean }).hidden
      if (hidden) expect(document.hidden).to.equal(hidden.get?.call(document))
    }
  })
})

describe('scrollDown', () => {
  it('scrolls a page that is long enough, and says how its frames went', async () => {
    const root = stage()
    root.innerHTML = '<div style="height: 6000px"></div>'
    const summary = await scrollDown(root, 200)
    expect(root.scrollTop).to.be.greaterThan(0)
    expect(summary.frames).to.be.greaterThan(2)
    expect(summary.medianMs).to.be.greaterThan(0)
  })

  it('stops at the bottom of a page that is short', async () => {
    const root = stage()
    root.innerHTML = '<div style="height: 320px"></div>'
    const summary = await scrollDown(root, 2000)
    expect(root.scrollTop).to.equal(20)
    expect(summary.frames).to.be.lessThan(40)
  })

  it('does not hang on a page that has nothing to scroll', async () => {
    const root = stage()
    const summary = await scrollDown(root, 2000)
    expect(summary.frames).to.equal(0)
  })
})

describe('scrollDown on a page that gets no frames', () => {
  it('ends with the frames it had, rather than waiting for ever', async () => {
    const root = stage()
    root.innerHTML = '<div style="height: 6000px"></div>'
    const real = window.requestAnimationFrame
    const waiting: FrameRequestCallback[] = []
    // (a hidden page: the browser makes no frames, and a callback asked for is never called)
    window.requestAnimationFrame = callback => waiting.push(callback)
    try {
      const summary = await scrollDown(root, 10, 20)
      expect(summary.frames).to.equal(0)
      // (and a frame that does come after it has ended changes nothing: the page is not scrolled on)
      const top = root.scrollTop
      for (const callback of waiting) callback(performance.now() + 5000)
      expect(root.scrollTop).to.equal(top)
    } finally {
      window.requestAnimationFrame = real
    }
  })
})

describe('speedTestReport', () => {
  const device: DeviceDetails = {
    deviceClass: 'tablet',
    touchPoints: 5,
    touch: true,
    browserName: 'Safari',
    browserVersion: '17',
    osName: 'iPadOS',
    pointer: 'coarse',
    hover: false,
    screen: '1024x1366',
    viewport: '1000x1350',
    pixelRatio: 2,
    displayMode: 'standalone',
  }
  const info = {
    supportId: '6144007e',
    version: '7d3c35fbfb62',
    device,
    online: true,
    userAgent: 'Mozilla/5.0 (Macintosh)',
  }
  const facts = { cores: 6, reducedMotion: false, serviceWorker: true, theme: 'dark' as const }
  const when = new Date('2026-11-27T21:30:00Z')
  const frames = (long: number, total = 120) => ({
    frames: total,
    long,
    worstMs: 40 + long * 30,
    medianMs: 16.7,
    p95Ms: 33.3,
  })
  const song = (overrides: Partial<SongTiming> = {}): SongTiming => ({
    pass: 1,
    index: 0,
    charted: true,
    drawMs: 140.4,
    move: frames(1, 20),
    scroll: frames(3),
    screens: 3.2,
    syncWrites: 0,
    elements: 5200,
    shadowRoots: 22,
    heapMb: null,
    ...overrides,
  })
  const outcome = (results: SongTiming[], overrides = {}): SetlistRunOutcome => ({
    songs: 2,
    passes: 2,
    openMs: 480.2,
    results,
    stopped: false,
    hidden: false,
    durationMs: 48_400,
    ...overrides,
  })
  const report = (results: SongTiming[], extra = {}) =>
    speedTestReport({
      info,
      facts,
      lowPower: 'unknown',
      outcome: outcome(results),
      note: '',
      when,
      ...extra,
    })

  it('starts with what Contact gives, so that it is found as any message is, and says what was run', () => {
    const lines = report([song()]).split('\n')
    expect(lines[0]).to.equal('Chordless speed test (report version 3)')
    const text = lines.join('\n')
    expect(text).to.contain('Support ID: 6144007e')
    expect(text).to.contain('Version: 7d3c35fbfb62')
    expect(text).to.contain('Device: tablet, coarse pointer, 5 touch points')
    expect(text).to.contain('Cores: 6, reduced motion: off, service worker: yes, theme: dark')
    expect(text).to.contain('Low Power Mode: not said')
    expect(text).to.contain('Run: 2026-11-27T21:30:00.000Z, taking 48 s')
    expect(text).to.contain(
      'A setlist of 2 songs, on the screen after 480 ms, run through 2 times.'
    )
  })

  it('says what the person said of Low Power Mode, and what they wrote', () => {
    expect(report([], { lowPower: 'on' })).to.contain('Low Power Mode: on')
    expect(report([], { lowPower: 'off' })).to.contain('Low Power Mode: off')
    expect(report([], { note: '  battery low ' })).to.contain('Note: battery low')
    expect(report([])).to.not.contain('Note:')
  })

  it('gives each song of each pass on a line, under a line for the pass, by its place and not its title', () => {
    const text = report([
      song(),
      song({ index: 1, charted: false, drawMs: 60, scroll: frames(0, 0), heapMb: 48 }),
      song({ pass: 2, scroll: frames(20), syncWrites: 316 }),
    ])
    expect(text).to.contain('Pass 1: 5 of 160 frames long, worst 130 ms.')
    expect(text).to.contain(
      '  Song 1: drawn after 140 ms, 3.2 screens tall. Moving to it: 1 of 20 frames long (5%), worst 70 ms, median 17 ms, 95th 33 ms. Scrolling: 3 of 120 frames long (3%), worst 130 ms, median 17 ms, 95th 33 ms. Page: 5200 elements, 22 shadow roots.'
    )
    // (a song with no chart, and a scroll with no frames is 0%, not not-a-number)
    expect(text).to.contain('Song 2: there after 60 ms, no chart.')
    expect(text).to.contain('0 of 0 frames long (0%)')
    expect(text).to.contain('48 MB of JavaScript')
    expect(text).to.contain('Pass 2: 21 of 140 frames long, worst 640 ms.')
    expect(text).to.contain('A sync wrote 316 records meanwhile.')
  })

  it('says when it stopped early, the page was hidden, or a frame did not come; and that reduced motion was on', () => {
    const text = speedTestReport({
      info,
      facts: { ...facts, cores: 0, reducedMotion: true },
      lowPower: 'unknown',
      outcome: outcome([song({ drawMs: null })], { stopped: true, hidden: true, openMs: null }),
      note: '',
      when,
    })
    expect(text).to.contain('Stopped before the end')
    expect(text).to.contain('The page was hidden while it ran')
    expect(text).to.contain('drawn after none (page hidden)')
    expect(text).to.contain('on the screen after none (page hidden)')
    expect(text).to.contain('Cores: not said, reduced motion: on')
  })
})

describe('deviceFacts', () => {
  afterEach(() => {
    document.documentElement.style.removeProperty('color-scheme')
  })

  it('says the theme the page is drawn in, as the theme manager sets it on the root', () => {
    document.documentElement.style.colorScheme = 'light'
    expect(deviceFacts().theme).to.equal('light')
    document.documentElement.style.colorScheme = 'dark'
    expect(deviceFacts().theme).to.equal('dark')
  })

  it('says it is not known when the root has no theme', () => {
    document.documentElement.style.removeProperty('color-scheme')
    expect(deviceFacts().theme).to.equal('unknown')
  })

  it('has the device’s own cores and reduced motion', () => {
    expect(deviceFacts().cores).to.equal(navigator.hardwareConcurrency)
    expect(deviceFacts().reducedMotion).to.be.a('boolean')
  })
})
