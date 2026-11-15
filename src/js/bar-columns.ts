/**
 * How many bars go on a line of a chart drawn as bars (docs/JAZZ_CHARTS.md, "Layout"): one number for the whole page, so
 * the barlines of one section are over those of the next. The bars are equal in width, because the width of a bar is
 * its time. 1, 2 or 4: more is too wide to read at a glance (8 was tried, on a wide screen, and looks wrong), and a four-bar
 * phrase is never split over two lines.
 */

/** The counts a line can have, most first */
const COLUMNS = [4, 2, 1] as const

/** How small the chords may get, as a share of their size, to keep two bars to a line rather than one */
export const MIN_SCALE = 0.8

/** How small they may get to have more than two: only a little, so that a narrow screen has two bars of a good size and not four small ones */
const MIN_SCALE_MORE = 0.9

export interface BarLayout {
  /** Bars to a line */
  columns: number
  /** The size of the chords: 1, or a little less where a bar's chords would not otherwise fit */
  scale: number
  /** What the widest bar of the page needs at full size, in pixels (set where the grids report): a bar is never narrower than that */
  minBar?: number
}

/**
 * The bars to a line and the size of the chords: the most bars that fit the width, which a line of the widest bar
 * (`minBar` pixels at full size, and it needs that much for its chords not to touch) fits if the chords shrink by no
 * more than `MIN_SCALE`; and not more than the longest section needs (a line of 4 for a section of two would be half
 * empty).
 */
/** A size of at most 1, to two places and rounded down: so a measure that is a hair different does not draw the chords again */
const shrink = (scale: number) => Math.floor(Math.min(1, scale) * 100) / 100

export function barLayout(width: number, minBar: number, longest: number): BarLayout {
  const holds = [1, 2, 4].find(n => n >= longest) ?? 4
  for (const n of COLUMNS) {
    if (n > holds) continue
    const scale = shrink(width / (n * minBar))
    if (scale >= (n === 2 ? MIN_SCALE : n > 2 ? MIN_SCALE_MORE : 0)) return { columns: n, scale }
  }
  return { columns: 1, scale: shrink(width / minBar) }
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
  /** The pixels the widest bar needs to show its chords without touching */
  minBar: number
  /** The width the grid has */
  width: number
  /** How many bars its longest section has */
  longest: number
}

export interface Columned {
  /** Called with the bars to a line and the size of the chords, when the page's change */
  setLayout(layout: BarLayout): void
}

const grids = new Map<Columned, GridSize>()
let scheduled = false

/** One grid's size, for the page's layout: the page's widest bar, its narrowest width, and its longest section */
export function reportSize(grid: Columned, size: GridSize): void {
  const before = grids.get(grid)
  // (to whole steps: a grid draws again when its chords change size, and measures them again, and the measure is never exact)
  const now = {
    minBar: Math.ceil(size.minBar / 8) * 8,
    width: Math.round(size.width),
    longest: size.longest,
  }
  if (
    before &&
    before.minBar === now.minBar &&
    before.width === now.width &&
    before.longest === now.longest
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
      Math.max(...all.map(g => g.minBar)),
      Math.max(...all.map(g => g.longest))
    )
    const minBar = Math.max(...all.map(g => g.minBar))
    for (const grid of grids.keys()) grid.setLayout({ ...layout, minBar })
  })
}

/** A grid that has left the page no longer counts */
export function forgetGrid(grid: Columned): void {
  grids.delete(grid)
}
