/**
 * How many bars go on a line of a chart drawn as bars (docs/JAZZ_CHARTS.md, "Layout"), and how wide they are: one answer for the
 * whole page, so the barlines of one section are over those of the next. The bars are equal in width, because the width of a bar
 * is its time. 1, 2 or 4: more is too wide to read at a glance (8 was tried, on a wide screen, and looks wrong), and a four-bar
 * phrase is never split over two lines.
 *
 * A bar is as wide as a typical bar needs (most have one or two chords). A crowded bar (three chords, or a long chord on the
 * fourth beat) does not make every bar wide: its chords are set smaller, as a chart does, down to `MIN_BAR_SCALE`.
 */

/** The counts a line can have, most first */
const COLUMNS = [4, 2, 1] as const

/** How small the chords of a crowded bar may get, as a share of their size */
export const MIN_BAR_SCALE = 0.6

/** How small a typical bar's chords may get to have a count of bars (a bar of one or two chords is full size, or nearly) */
const TYPICAL_SCALE = 0.9

/** What the bars of the page need: the width of a typical one and of the most crowded, in pixels, at full size */
export interface BarNeeds {
  typical: number
  max: number
}

export interface BarLayout {
  /** Bars to a line */
  columns: number
  /** The width of each bar, in pixels (a bar is also never less than a few chord heights: the grid's style) */
  barWidth: number
}

/** A percentile of the needs of all the bars of a page (to the whole pixel, so that a measure that is a hair different is the same) */
export function needsOf(all: number[]): BarNeeds {
  const needs = all.filter(n => n > 0).sort((a, b) => a - b)
  if (!needs.length) return { typical: 0, max: 0 }
  return {
    typical: Math.ceil(needs[Math.floor((needs.length - 1) * 0.75)] as number),
    max: Math.ceil(needs[needs.length - 1] as number),
  }
}

/**
 * The bars to a line and their width: the most that fit the width, so that a typical bar has its chords at about full size
 * (`TYPICAL_SCALE`) and the most crowded has them at no less than `MIN_BAR_SCALE`; and not more than the longest section has
 * (a line of 4 for a section of two would be half empty). A bar is as wide as a typical one needs, or as the most crowded
 * needs at its smallest, whichever is more, and never wider than the line has room for.
 */
export function barLayout(width: number, needs: BarNeeds, longest: number): BarLayout {
  const holds = [1, 2, 4].find(n => n >= longest) ?? 4
  const wanted = Math.max(needs.typical, needs.max * MIN_BAR_SCALE)
  for (const n of COLUMNS) {
    if (n > holds) continue
    const room = width / n
    if (n === 1 || (room >= needs.typical * TYPICAL_SCALE && room >= needs.max * MIN_BAR_SCALE))
      return { columns: n, barWidth: Math.floor(Math.min(room, wanted)) }
  }
  return { columns: 1, barWidth: Math.floor(Math.min(width, wanted)) }
}

/** What decides where a line of bars ends */
export interface RowBar {
  barline: string
  repeatStart: boolean
}

/**
 * The bars in lines: a line is as many bars as the page chose, and also ends after a double bar, a final bar and a
 * repeat's end, and a repeat's start begins one: a sign like that is where the eye goes, and in the middle of a line it is
 * lost.
 */
export function barRows<T extends RowBar>(bars: T[], columns: number): T[][] {
  const rows: T[][] = []
  let row: T[] = []
  const ends = (bar: T) =>
    bar.barline === 'double' || bar.barline === 'final' || bar.barline === 'repeat-end'
  for (const bar of bars) {
    if (row.length && (row.length >= columns || bar.repeatStart)) {
      rows.push(row)
      row = []
    }
    row.push(bar)
    if (ends(bar)) {
      rows.push(row)
      row = []
    }
  }
  if (row.length) rows.push(row)
  return rows
}

/** What a bar grid on the page tells the others about itself */
export interface GridSize {
  /** What each of the grid's bars needs to show its chords without touching, in pixels, at full size */
  needs: number[]
  /** The width the grid has */
  width: number
  /** How many bars its longest section has */
  longest: number
}

export interface Columned {
  /** Called with the bars to a line and their width, when the page's change */
  setLayout(layout: BarLayout): void
}

const grids = new Map<Columned, GridSize>()
let scheduled = false

/** One grid's size, for the page's layout: what its bars need, its width, and its longest section */
export function reportSize(grid: Columned, size: GridSize): void {
  const before = grids.get(grid)
  // (to whole steps: a grid draws again when its chords change size, and measures them again, and the measure is never exact)
  const now = {
    needs: size.needs.map(n => Math.ceil(n / 8) * 8),
    width: Math.round(size.width),
    longest: size.longest,
  }
  if (
    before &&
    before.width === now.width &&
    before.longest === now.longest &&
    before.needs.length === now.needs.length &&
    before.needs.every((n, i) => n === now.needs[i])
  )
    return
  grids.set(grid, now)
  if (scheduled) return
  scheduled = true
  queueMicrotask(() => {
    scheduled = false
    const all = [...grids.values()]
    if (!all.length) return
    const layout = barLayout(
      Math.min(...all.map(g => g.width)),
      needsOf(all.flatMap(g => g.needs)),
      Math.max(...all.map(g => g.longest))
    )
    for (const grid of grids.keys()) grid.setLayout(layout)
  })
}

/** A grid that has left the page no longer counts */
export function forgetGrid(grid: Columned): void {
  grids.delete(grid)
}
