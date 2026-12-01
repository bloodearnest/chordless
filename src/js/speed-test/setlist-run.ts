/**
 * The speed test (docs/SPEED_TEST.md): one of the person's own setlists, run through on the setlist page as they would
 * use it, like a game's benchmark. Each song is moved to (right, as a swipe would) and scrolled from top to bottom, one
 * after another to the end, and then the whole setlist again: a song that is slow both times is slow for what it is, and
 * one slow only the second time is slow for how long the page had been running.
 *
 * This is the run itself, on whatever page it is given (`SetlistRunPage`): opening the setlist, and putting the person
 * back where they were, are the app's (setlist-run-app.ts).
 */
import { DataChangeEvent } from '../data-changes.ts'
import { afterPaint } from '../telemetry/frames.ts'
import { countTree, type FrameSummary, recordFrames, scrollDown, settle } from './measure.ts'

/** What one song took, on one pass */
export interface SongTiming {
  /** 1 or 2 */
  pass: number
  /** Its place in the setlist, from 0 */
  index: number
  /** It had a chart to draw (a song that is missing from the library has none) */
  charted: boolean
  /** From asking for the song until it had arrived, its chart drawn, and the browser had painted (null: no frame came) */
  drawMs: number | null
  /** The frames from asking for the song until it was there */
  move: FrameSummary
  /** The frames of scrolling it from top to bottom */
  scroll: FrameSummary
  /** How tall it is, in screens */
  screens: number
  /** Records a sync wrote while the song was timed */
  syncWrites: number
  /** Elements in the whole setlist page, shadow roots included, once the song was there */
  elements: number
  shadowRoots: number
  /** The page's JavaScript heap, in MB, where the browser says (not Safari) */
  heapMb: number | null
}

export interface SetlistRunOutcome {
  songs: number
  passes: number
  /** From asking for the setlist until it was on the screen (null: no frame came) */
  openMs: number | null
  results: SongTiming[]
  /** Stopped before the end (the person touched the screen) */
  stopped: boolean
  /** The page was hidden at some point (the screen locked, or another app came in front) */
  hidden: boolean
  durationMs: number
}

export interface Progress {
  pass: number
  passes: number
  /** The song, from 0 */
  index: number
  songs: number
}

/** The setlist page, as the run sees it */
export interface SetlistRunPage {
  /** Show a song (-1: the overview), as the app does when it is moved to */
  open(index: number): unknown
  /** The setlist page's elements: null until it is on the page */
  root(): ParentNode | null
}

export interface SetlistRunOptions {
  signal: AbortSignal
  onProgress(progress: Progress): void
  /** How many times through the setlist */
  passes?: number
  /** The longest a song is scrolled for: a very long one is not scrolled to its end */
  maxScrollMs?: number
  /** How long to wait for the setlist, or a song, to be there before it is said it did not come */
  timeoutMs?: number
}

/** Each song is scrolled until it reaches its end, or for this long */
export const MAX_SCROLL_MS = 15_000

const WAIT_MS = 15_000

/** How close the row has to be to a song for it to have arrived, in px */
const ARRIVED_PX = 2

const nextFrame = () => new Promise<number>(resolve => requestAnimationFrame(resolve))

/** Look each frame until `found` gives something, or the time is up */
async function waitFor<T>(found: () => T | null | undefined, timeoutMs: number): Promise<T> {
  const until = performance.now() + timeoutMs
  for (;;) {
    const value = found()
    if (value) return value
    if (performance.now() > until)
      throw new Error('The setlist page did not show what it was asked for')
    // (a hidden page gets no frames: a timer looks instead)
    await (document.hidden ? new Promise(resolve => setTimeout(resolve, 100)) : nextFrame())
  }
}

const songsIn = (root: ParentNode) =>
  root.querySelectorAll('.song-container > [id^="song-"]').length

function heapMb(): number | null {
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory
  /* v8 ignore next -- Safari and Firefox do not say: the tests run in Chromium, which does */
  return memory ? Math.round(memory.usedJSHeapSize / 1e6) : null
}

/** The song's place in the row, once the row has come to it and its chart is drawn */
async function arrived(
  page: SetlistRunPage,
  index: number,
  timeoutMs: number
): Promise<HTMLElement> {
  const song = await waitFor(() => {
    const root = page.root()
    const section = root?.querySelector<HTMLElement>(`#song-${index}`)
    const row = section?.parentElement
    if (!section || !row || Math.abs(row.scrollLeft - section.offsetLeft) > ARRIVED_PX) return null
    // (a song with a chart is there once the chart is: it is drawn as it comes near)
    const content = section.querySelector('.song-content')
    if (content && !content.querySelector('song-display')) return null
    return section
  }, timeoutMs)
  await settle(song)
  return song
}

/** Run through the setlist on `page`, which the caller has opened, on the screen */
export async function runThroughSetlist(
  page: SetlistRunPage,
  {
    signal,
    onProgress,
    passes = 2,
    maxScrollMs = MAX_SCROLL_MS,
    timeoutMs = WAIT_MS,
  }: SetlistRunOptions
): Promise<SetlistRunOutcome> {
  const started = performance.now()
  let hidden = document.hidden
  const onVisibility = () => {
    if (document.hidden) hidden = true
  }
  let syncWrites = 0
  const onData = (event: Event) => {
    const { change } = event as DataChangeEvent
    if (change.origin === 'sync') syncWrites += change.ids?.length ?? 1
  }
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener(DataChangeEvent.type, onData)
  const results: SongTiming[] = []
  let songs = 0
  let openMs: number | null = null
  try {
    const root = await waitFor(() => {
      const shown = page.root()
      return shown && songsIn(shown) > 0 ? shown : null
    }, timeoutMs)
    songs = songsIn(root)
    const painted = await afterPaint(timeoutMs)
    /* v8 ignore next -- a page hidden as the setlist opened has no frame (the report says it was hidden) */
    openMs = painted === null ? null : painted - started

    for (let pass = 1; pass <= passes; pass++) {
      for (let index = 0; index < songs; index++) {
        if (signal.aborted) break
        onProgress({ pass, passes, index, songs })
        syncWrites = 0
        const frames = recordFrames()
        const asked = performance.now()
        await page.open(index)
        const song = await arrived(page, index, timeoutMs)
        const drawn = await afterPaint(timeoutMs)
        const move = frames.stop()
        const tree = countTree(root)
        const charted = song.querySelector('song-display') !== null
        const screens = song.scrollHeight / Math.max(1, song.clientHeight)
        // (stopped while it moved: the scroll is not begun)
        if (signal.aborted) break
        const scroll = await scrollDown(song, maxScrollMs)
        // (put back at its top, as the app leaves a song that is moved on from)
        song.scrollTop = 0
        results.push({
          pass,
          index,
          charted,
          /* v8 ignore next -- a page hidden as the song came has no frame (the report says it was hidden) */
          drawMs: drawn === null ? null : drawn - asked,
          move,
          scroll,
          screens: Math.round(screens * 10) / 10,
          syncWrites,
          elements: tree.elements,
          shadowRoots: tree.shadowRoots,
          heapMb: heapMb(),
        })
      }
    }
  } finally {
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener(DataChangeEvent.type, onData)
  }
  return {
    songs,
    passes,
    openMs,
    results,
    stopped: signal.aborted,
    hidden,
    durationMs: performance.now() - started,
  }
}
