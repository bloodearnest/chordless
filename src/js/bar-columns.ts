/**
 * How many cells go on a line of a chart drawn as bars (docs/JAZZ_CHARTS.md, "Layout"), and how wide a cell is: one answer for the
 * whole page, so the barlines of one section are over those of the next. 1, 2 or 4 cells: more is too wide to read at a glance
 * (8 was tried, and looks wrong), and a four-bar phrase is never split over two lines.
 *
 * A bar is a cell wide, if its chords fit one (most bars have one or two). A long chord is squeezed horizontally and not vertically, a
 * little, to fit (as iReal's narrow chords are); if a bar is more than that, **the whole section** takes two cells to a bar and
 * has two bars to a line, so every line of a section has the same number of bars, and the barlines are on the same lines. Nothing is
 * made smaller, and nothing made wider for all of them.
 */

/** The counts of cells a line can have, most first */
const COLUMNS = [4, 2, 1] as const

/** How small the chords of the whole page may get, to have a count of cells: only a little, so a narrow screen has bars of a good size */
const MIN_PAGE_SCALE = 0.88

/**
 * How much wider than a typical bar a cell may be, where the line has the room and a bar of the page needs it: a bar of two chords (a typical
 * bar has one) then fits one cell, and a section of them has four bars to a line and not two. A page of short chords is not made wider by it.
 */
const STRETCH = 1.6

/** How far a bar's chords may be squeezed, as a share of their width, before the bar takes another cell */
const SQUEEZE_AT = 0.8

/** How far they may be squeezed at all (a chord is narrow, not crushed) */
export const MIN_SQUEEZE = 0.7

/** How small the chords of a bar that does not fit even so may get (rare: five chords in a bar) */
export const MIN_BAR_FIT = 0.6

export interface BarLayout {
  /** Cells to a line */
  columns: number
  /** The size of the chords on the page: 1, or a little less on a narrow screen */
  scale: number
  /** The width of a cell, in pixels */
  cell: number
  /** Whether a bar anywhere on the page shows a time signature: every bar has the gutter for one, so chords line up from section to section */
  sig?: boolean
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
 * two would be half empty). A cell is as wide as a typical bar needs; wider where the line has room and the widest bar of the page would then fit one (up to `STRETCH` typical bars).
 */
export function barLayout(
  width: number,
  typical: number,
  longest: number,
  /** What the widest bar of the page needs */
  widest = 0
): BarLayout {
  const holds = [1, 2, 4].find(n => n >= longest) ?? 4
  const n = COLUMNS.filter(
    c => c <= holds && (c === 1 || width / c >= typical * MIN_PAGE_SCALE)
  )[0] as number
  const room = width / n
  // (the scale to two places and rounded down: a measure that is a hair different does not draw the chords again)
  const scale = typical ? Math.floor(Math.min(1, room / typical) * 100) / 100 : 1
  // (as wide as typical bars need; wider, to the room the line has and `STRETCH`, where the widest bar would fit one cell by it)
  const wanted = typical
    ? Math.max(typical, Math.ceil(Math.min(widest * SQUEEZE_AT, typical * STRETCH)))
    : room
  return { columns: n, scale, cell: Math.floor(Math.min(room, wanted)) }
}

/**
 * How many cells a bar takes: one, if its chords fit one when squeezed a little, or else two (never more than a line, and never
 * more than two: a bar that is more than that has its chords squeezed to fit, or in the end smaller)
 */
export function spanOf(need: number, layout: BarLayout): number {
  const wide = need * layout.scale
  if (layout.columns < 2 || wide * SQUEEZE_AT <= layout.cell) return 1
  return 2
}

/** How much a bar's chords are squeezed, horizontally: not at all if they fit the cells it has, else to fit them, to `MIN_SQUEEZE` */
export function squeezeOf(need: number, layout: BarLayout, span: number): number {
  const wide = need * layout.scale
  const room = span * layout.cell
  if (!wide || wide <= room) return 1
  return Math.floor(Math.max(MIN_SQUEEZE, room / wide) * 100) / 100
}

/** The size of a bar's chords where even squeezed they do not fit its cells: smaller, to `MIN_BAR_FIT` (rare) */
export function fitOf(need: number, layout: BarLayout, span: number): number {
  const wide = need * layout.scale * MIN_SQUEEZE
  const room = span * layout.cell
  if (!wide || wide <= room) return 1
  return Math.floor(Math.max(MIN_BAR_FIT, room / wide) * 100) / 100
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
 * The bars in lines of cells, for a section: the lines are those of `barRows` (as many bars as there are cells, and a double bar or
 * the end of a repeat ends one); with bars of `span` cells (two, for a section with a bar too long for one) a line is then
 * split into lines of as many bars as there are room for, two of two cells. Every bar of the section is as wide as the others, so
 * every line has the same number of bars and the barlines are over one another.
 */
export function barLines<T extends RowBar>(bars: T[], columns: number, span: number): Cell<T>[][] {
  const out: Cell<T>[][] = []
  const per = Math.max(1, Math.floor(columns / Math.max(1, span)))
  for (const row of barRows(bars, columns)) {
    for (let i = 0; i < row.length; i += per)
      out.push(row.slice(i, i + per).map(bar => ({ bar, span })))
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
  /** Whether one of its bars shows a time signature */
  sig: boolean
}

export interface Columned {
  /** Called with the bars to a line and their width, when the page's change */
  setLayout(layout: BarLayout): void
  /**
   * The grids that are laid out together: those of the page are one group (none given), and those of a print's paper another, which
   * is laid out at the width it prints at, and must not change the layout of the page it is on
   */
  group?: string
}

const grids = new Map<Columned, GridSize>()
let scheduled = false

/** One grid's size, for the page's layout: what its bars need, its width, and its longest section */
export function reportSize(grid: Columned, size: GridSize): void {
  // (a grid with no width is not on a screen, a print's paper: it has nothing to say of how wide a line is, and would make it none)
  if (!size.width) {
    grids.delete(grid)
    return
  }
  const before = grids.get(grid)
  // (to whole steps: a grid draws again when its chords change size, and measures them again, and the measure is never exact)
  const now = {
    needs: size.needs.map(n => Math.ceil(n / 8) * 8),
    width: Math.round(size.width),
    longest: size.longest,
    sig: size.sig,
  }
  if (
    before &&
    before.width === now.width &&
    before.longest === now.longest &&
    before.sig === now.sig &&
    // (the same needs: whole numbers, so their text says whether they are)
    before.needs.join() === now.needs.join()
  )
    return
  grids.set(grid, now)
  if (scheduled) return
  scheduled = true
  queueMicrotask(() => {
    scheduled = false
    // (each group has the layout its own grids say: the page's, and a print's paper at its width)
    const groups = new Map<string, [Columned, GridSize][]>()
    for (const entry of grids) {
      const name = entry[0].group ?? ''
      groups.set(name, [...(groups.get(name) ?? []), entry])
    }
    for (const members of groups.values()) {
      const all = members.map(([, size]) => size)
      const layout = {
        ...barLayout(
          Math.min(...all.map(g => g.width)),
          needsOf(all.flatMap(g => g.needs)),
          Math.max(...all.map(g => g.longest)),
          Math.max(0, ...all.flatMap(g => g.needs))
        ),
        sig: all.some(g => g.sig),
      }
      for (const [grid] of members) grid.setLayout(layout)
    }
  })
}

/** A grid that has left the page no longer counts */
export function forgetGrid(grid: Columned): void {
  grids.delete(grid)
}
