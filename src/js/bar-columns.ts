/**
 * How many cells go on a line of a chart drawn as bars (docs/JAZZ_CHARTS.md, "Layout"), and how wide a cell is: one answer for the
 * whole page, so the barlines of one section are over those of the next. 1, 2 or 4 cells: more is too wide to read at a glance
 * (8 was tried, and looks wrong), and a four-bar phrase is never split over two lines.
 *
 * A bar is a cell wide, if its chords fit one (most bars have one or two). A bar that does not fit takes two cells, or four,
 * as a chart does (iReal's too long bar spans two cells): its line is then two bars of two cells, and the chords stay the size they
 * are. Nothing is made smaller for a crowded bar, or made wider for all of them.
 */

/** The counts of cells a line can have, most first */
const COLUMNS = [4, 2, 1] as const

/** How small the chords of the whole page may get, to have a count of cells: only a little, so a narrow screen has bars of a good size */
const MIN_PAGE_SCALE = 0.88

/** How much over the cells it has a bar may be and still have them: its chords have a gap round them that it can do without */
const SLACK = 1.15

/** How small the chords of a bar that is wider than a whole line may get (rare: five chords in a bar) */
export const MIN_BAR_FIT = 0.6

export interface BarLayout {
  /** Cells to a line */
  columns: number
  /** The size of the chords on the page: 1, or a little less on a narrow screen */
  scale: number
  /** The width of a cell, in pixels */
  cell: number
}

/**
 * What a typical bar needs, from what all the bars of the page do (the 75th percentile, to the whole pixel: most bars have one or two
 * chords, and a few crowded ones should not make every bar wide)
 */
export function needsOf(all: number[]): number {
  const needs = all.filter(n => n > 0).sort((a, b) => a - b)
  if (!needs.length) return 0
  return Math.ceil(needs[Math.floor((needs.length - 1) * 0.75)] as number)
}

/**
 * The cells to a line, their width and the size of the chords: the most cells that fit the width with a typical bar (`typical`
 * pixels at full size) in each at about full size; and not more than the longest section has bars (a line of 4 for a section of
 * two would be half empty). A cell is as wide as a typical bar needs, and never wider than the line has room for.
 */
export function barLayout(width: number, typical: number, longest: number): BarLayout {
  const holds = [1, 2, 4].find(n => n >= longest) ?? 4
  for (const n of COLUMNS) {
    if (n > holds) continue
    const room = width / n
    if (n === 1 || room >= typical * MIN_PAGE_SCALE) {
      // (the scale to two places and rounded down: a measure that is a hair different does not draw the chords again)
      const scale = typical ? Math.floor(Math.min(1, room / typical) * 100) / 100 : 1
      return { columns: n, scale, cell: Math.floor(Math.min(room, typical || room)) }
    }
  }
  return { columns: 1, scale: 1, cell: Math.floor(width) }
}

/** How many cells a bar takes: one, if its chords fit one, or two, or four (never more than a line) */
export function spanOf(need: number, layout: BarLayout): number {
  const wide = need * layout.scale
  for (const span of [1, 2, 4]) {
    if (span >= layout.columns) return layout.columns
    // (a little over is fine: what a bar needs has a gap round each chord that it can do without, and a bar that is over by a hair
    // would otherwise take the whole line, and its neighbours each a line of their own)
    if (wide <= span * layout.cell * SLACK) return span
  }
  return layout.columns
}

/** The size of a bar's chords where it is wider than a whole line: smaller to fit it, to `MIN_BAR_FIT` */
export function fitOf(need: number, layout: BarLayout): number {
  const wide = need * layout.scale
  const line = layout.columns * layout.cell
  if (!wide || wide <= line) return 1
  return Math.floor(Math.max(MIN_BAR_FIT, line / wide) * 100) / 100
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

/** A bar in its line: the bar, and the cells it takes */
export interface Cell<T> {
  bar: T
  span: number
}

/**
 * The bars in lines of cells. The lines are those of `barRows` (as many bars as there are cells, and a double bar or the end of a
 * repeat ends one); a line with a bar that takes two cells is then two lines of two bars, each of two cells: as iReal does with a
 * bar that is too long. Every bar of a line is as wide as the widest, so the barlines of the lines are over one another, on the
 * lines of the cells. A bar that takes a whole line is a line of its own, and the bars on either side of it stay as they were.
 */
export function barLines<T extends RowBar>(
  bars: T[],
  columns: number,
  spanOfBar: (bar: T) => number
): Cell<T>[][] {
  const out: Cell<T>[][] = []
  const spread = (group: T[]) => {
    if (!group.length) return
    const span = Math.min(columns, Math.max(1, ...group.map(spanOfBar)))
    const per = Math.max(1, Math.floor(columns / span))
    for (let i = 0; i < group.length; i += per)
      out.push(group.slice(i, i + per).map(bar => ({ bar, span })))
  }
  for (const row of barRows(bars, columns)) {
    let group: T[] = []
    for (const bar of row) {
      if (columns > 1 && spanOfBar(bar) >= columns) {
        spread(group)
        group = []
        out.push([{ bar, span: columns }])
      } else group.push(bar)
    }
    spread(group)
  }
  return out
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
