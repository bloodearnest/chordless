/**
 * Does the setlist's layout agree with itself after the screen was turned? An iPad on iOS 17 was
 * seen, after a rotation, with the header's round buttons wider than they are tall, and a swipe
 * between songs stopping half way: the songs were not as wide as the row that scrolls them, so the
 * snap points were not where the songs are. Nothing in our CSS can do that (the buttons are a
 * 2.5rem square, the songs `width: 100%` of the row), so it is the browser laying out with a
 * stale width, and it did not put itself right until the person swiped back.
 *
 * After a resize that has settled (and once more late, as iOS settles late) this reads the
 * layout, reports problems (`chordless.layout.check`, docs/OBSERVABILITY.md), and puts the row back
 * on the nearest song if it is stopped between two. It cannot put the buttons right; it says whether they still are.
 */
import { getTelemetryPreference } from '../preferences.ts'
import { recordSpan } from '../telemetry/telemetry.ts'

const round = (value: number) => Math.round(value * 10) / 10

/** Pixels the numbers may differ by before they are said to disagree (fractions of a pixel are layout's rounding) */
const TOLERANCE = 1.5
/** How far from square a button may be: a hairline of border rounding, not a stretched circle */
const SQUARE = 0.05
/** Checks reported in one page load: a person turning the screen back and forth is one problem */
const MAX_REPORTS = 12
/** After the last resize: when it has settled, and when iOS has really settled */
const SETTLE_MS = [400, 1500] as const

export interface LayoutReading {
  /** The layout viewport's width: `innerWidth` and the document element's, which agree unless the page is wider than the screen */
  innerWidth: number
  clientWidth: number
  /** The visual viewport's, where the browser has one */
  visualWidth: number | null
  /** How wide the row of songs is, and how wide its first song is */
  containerWidth: number
  sectionWidth: number
  /** How far the row is scrolled from the nearest song's start (0 when it is stopped on one) */
  snapOffset: number
  /** The most a header button is from square, as the fraction its width is over its height (0: all square) */
  buttonStretch: number
  /** Which button that is, and its size: `overview-action 56x40` (empty when all are square) */
  buttonWorst: string
}

/** What does not agree, by the names the reports use */
export function layoutProblems(reading: LayoutReading): string[] {
  const problems: string[] = []
  if (Math.abs(reading.innerWidth - reading.clientWidth) > TOLERANCE) problems.push('viewport')
  if (
    reading.visualWidth !== null &&
    Math.abs(reading.visualWidth - reading.innerWidth) > TOLERANCE
  )
    problems.push('visual_viewport')
  if (Math.abs(reading.sectionWidth - reading.containerWidth) > TOLERANCE)
    problems.push('section_width')
  if (reading.snapOffset > TOLERANCE) problems.push('off_snap')
  if (reading.buttonStretch > SQUARE) problems.push('button_shape')
  return problems
}

const sectionsOf = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>(':scope > .section'))

/** Where a song starts along the row's scrolling (not `offsetLeft`, which is from whatever is positioned) */
const startOf = (section: HTMLElement, container: HTMLElement) =>
  section.getBoundingClientRect().left -
  container.getBoundingClientRect().left -
  container.clientLeft +
  container.scrollLeft

/** The song whose start the row is nearest to, and how far from it the row is */
function nearest(container: HTMLElement): { start: number; distance: number } | undefined {
  let best: { start: number; distance: number } | undefined
  for (const section of sectionsOf(container)) {
    const start = startOf(section, container)
    const distance = Math.abs(start - container.scrollLeft)
    if (!best || distance < best.distance) best = { start, distance }
  }
  return best
}

/** Look at the layout; null if the songs are not there (yet) */
export function readLayout(root: HTMLElement, container: HTMLElement): LayoutReading | null {
  const first = sectionsOf(container)[0]
  const target = nearest(container)
  if (!first || !target) return null
  const buttons = [
    ...(root.querySelector('app-header')?.shadowRoot?.querySelectorAll('.icon-button') ?? []),
    ...root.querySelectorAll('.overview-action, .live-status'),
  ]
  let buttonStretch = 0
  let buttonWorst = ''
  for (const button of buttons) {
    const { width, height } = button.getBoundingClientRect()
    // (one that is not shown has no size: nothing to say of it)
    if (width > 0 && height > 0) {
      const stretch = Math.abs(width / height - 1)
      if (stretch > buttonStretch) {
        buttonStretch = stretch
        buttonWorst = `${button.className.toString().trim().replace(/\s+/g, '.')} ${round(width)}x${round(height)}`
      }
    }
  }
  return {
    innerWidth: window.innerWidth,
    clientWidth: document.documentElement.clientWidth,
    visualWidth: window.visualViewport?.width ?? null,
    containerWidth: container.clientWidth,
    sectionWidth: first.getBoundingClientRect().width,
    snapOffset: target.distance,
    buttonStretch,
    buttonWorst,
  }
}

/** Put the row on the song it is nearest to; whether it had to move */
export function snapToNearest(container: HTMLElement): boolean {
  const target = nearest(container)
  if (!target || target.distance <= TOLERANCE) return false
  // (instant: the stylesheet's smooth scrolling would animate, and the row is wrong now)
  container.scrollTo({ left: target.start, behavior: 'instant' })
  return true
}

export interface LayoutWatch {
  root: HTMLElement
  /** The row of songs (the setlist page makes it as it shows the setlist) */
  container: () => HTMLElement
  signal: AbortSignal
  /** After the last resize, in ms: when it has settled, and late (the tests make these short) */
  delays?: readonly number[]
}

/** Why a check was made, other than the screen being turned: the page was opened, the first swipe was made */
export type LayoutCheckReason = 'open' | 'swipe'

export interface LayoutWatcher {
  /** The session reads these totals on leaving, including checks before its first paint. */
  summary: { checks: number; failures: number; maxResizes: number; maxVisualResizes: number }
  /**
   * Check once, late (when iOS has really settled), and say why. The row has been seen stopped between
   * two songs, and a header button squashed, with no turn of the screen to be found (docs/OBSERVABILITY.md),
   * so the page asks for one when it opens and after the first swipe as well.
   */
  checkSoon(reason: LayoutCheckReason): void
}

/**
 * What the viewport did across a burst of resizes. A swarm of them (30 to 60 in a third of a second, with
 * the width and the orientation unchanged) came just before every stretch of slow compositing in four
 * recordings of an iPad, and nothing said what changed: the height, or the visual viewport's scale.
 */
interface ViewportTrace {
  /** `resize` events on the window, and on the visual viewport, since the burst began */
  resizes: number
  visualResizes: number
  /** The least and most of the layout viewport's height, the visual viewport's height and its scale (in percent) */
  height: [number, number]
  visualHeight: [number, number]
  scalePct: [number, number]
}

const freshTrace = (): ViewportTrace => ({
  resizes: 0,
  visualResizes: 0,
  height: [Infinity, -Infinity],
  visualHeight: [Infinity, -Infinity],
  scalePct: [Infinity, -Infinity],
})

const widen = (range: [number, number], value: number) => {
  range[0] = Math.min(range[0], value)
  range[1] = Math.max(range[1], value)
}

/** What the span says of the viewport: now, and across the burst (the visual viewport's, where the browser has one) */
function viewportAttributes(trace: ViewportTrace) {
  const visual = window.visualViewport
  return {
    'chordless.layout.inner_height': round(window.innerHeight),
    'chordless.layout.resizes': trace.resizes,
    'chordless.layout.visual_resizes': trace.visualResizes,
    ...(trace.resizes + trace.visualResizes === 0
      ? {}
      : {
          'chordless.layout.height_min': round(trace.height[0]),
          'chordless.layout.height_max': round(trace.height[1]),
        }),
    ...(visual === null || visual === undefined
      ? {}
      : {
          'chordless.layout.visual_height': round(visual.height),
          'chordless.layout.visual_scale_pct': Math.round(visual.scale * 100),
          ...(trace.resizes + trace.visualResizes === 0
            ? {}
            : {
                'chordless.layout.visual_height_min': round(trace.visualHeight[0]),
                'chordless.layout.visual_height_max': round(trace.visualHeight[1]),
                'chordless.layout.visual_scale_pct_min': trace.scalePct[0],
                'chordless.layout.visual_scale_pct_max': trace.scalePct[1],
              }),
        }),
  }
}

/**
 * Check, report and mend the layout after the screen is turned or resized, and when asked
 * (`checkSoon`), until `signal` aborts
 */
export function watchLayout({
  root,
  container,
  signal,
  delays = SETTLE_MS,
}: LayoutWatch): LayoutWatcher {
  let timers: ReturnType<typeof setTimeout>[] = []
  const asked: ReturnType<typeof setTimeout>[] = []
  const summary = { checks: 0, failures: 0, maxResizes: 0, maxVisualResizes: 0 }
  /** When the row was last scrolling: a swipe in progress is not stopped between two songs */
  let scrolledAt = 0
  /** What the viewport did since the burst of resizes began: it is read by the checks that follow it */
  let trace = freshTrace()
  const note = () => {
    widen(trace.height, window.innerHeight)
    const visual = window.visualViewport
    if (visual) {
      widen(trace.visualHeight, visual.height)
      widen(trace.scalePct, Math.round(visual.scale * 100))
    }
  }
  const check = (phase: 'settled' | 'late' | LayoutCheckReason) => {
    if (signal.aborted) return
    const row = container()
    const before = readLayout(root, row)
    if (!before) return
    // (a row still scrolling is not stopped between two songs: the browser puts it on one itself
    // after a resize, animated, so what is read of it now is not yet an answer)
    const moving = performance.now() - scrolledAt < 300
    const problems = layoutProblems(before).filter(problem => !(moving && problem === 'off_snap'))
    const healed = !moving && problems.includes('off_snap') ? snapToNearest(row) : false
    const after = healed ? readLayout(root, row) : null
    const still = after ? layoutProblems(after) : problems
    if (!getTelemetryPreference()) return
    summary.checks++
    summary.maxResizes = Math.max(summary.maxResizes, trace.resizes)
    summary.maxVisualResizes = Math.max(summary.maxVisualResizes, trace.visualResizes)
    if (!problems.length) return
    summary.failures++
    if (summary.failures > MAX_REPORTS) return
    recordSpan('chordless.layout.check', {
      'chordless.layout.phase': phase,
      'chordless.layout.ok': false,
      'chordless.layout.problems': problems.join(','),
      'chordless.layout.moving': moving,
      'chordless.layout.healed': healed,
      'chordless.layout.still': still.join(','),
      'chordless.layout.orientation': screen.orientation.type,
      'chordless.layout.inner_width': round(before.innerWidth),
      'chordless.layout.client_width': round(before.clientWidth),
      ...(before.visualWidth === null
        ? {}
        : { 'chordless.layout.visual_width': round(before.visualWidth) }),
      'chordless.layout.container_width': round(before.containerWidth),
      'chordless.layout.section_width': round(before.sectionWidth),
      'chordless.layout.snap_offset': round(before.snapOffset),
      'chordless.layout.button_stretch': round(before.buttonStretch * 100) / 100,
      // (whole percent too: the first reports had no stretch, and a column of 0s kept it from showing a fraction)
      'chordless.layout.button_stretch_pct': Math.round(before.buttonStretch * 100),
      'chordless.layout.button_worst': before.buttonWorst,
      ...viewportAttributes(trace),
    })
  }
  const schedule = () => {
    for (const timer of timers) clearTimeout(timer)
    timers = delays.map((ms, index) =>
      setTimeout(() => {
        check(index === 0 ? 'settled' : 'late')
        // (the burst is over once the late check has said what it did)
        if (index === delays.length - 1) trace = freshTrace()
      }, ms)
    )
  }
  const resized = () => {
    trace.resizes++
    note()
    schedule()
  }
  const visualResized = () => {
    trace.visualResizes++
    note()
    schedule()
  }
  const scrolled = () => {
    scrolledAt = performance.now()
  }
  window.addEventListener('resize', resized, { signal })
  window.addEventListener('orientationchange', resized, { signal })
  // (the visual viewport has its own: a change of its size or scale, with the layout viewport's unchanged)
  window.visualViewport?.addEventListener('resize', visualResized, { signal })
  // (scroll does not bubble: captured, it is seen from the row)
  window.addEventListener('scroll', scrolled, { signal, capture: true, passive: true })
  signal.addEventListener('abort', () => {
    for (const timer of [...timers, ...asked]) clearTimeout(timer)
  })
  return {
    summary,
    checkSoon(reason) {
      if (signal.aborted) return
      asked.push(setTimeout(() => check(reason), Math.max(0, ...delays)))
    },
  }
}
