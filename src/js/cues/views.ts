/**
 * Where a section's cues are in the view it is shown in (docs/CUES.md, "Lines and bars"): one on a line is over a bar in the grid of
 * bars, and one on a bar is on a line where the words are shown, so that everyone has it at the same place in the song. One that has no place in a
 * view is with the section's own, on its title: it is never left out.
 */

import { chordKey, type PlacedBar } from '../chart/section-bars.ts'
import type { ChartLine, ShownCue } from '../data-types.ts'
import type { SectionCues } from './shown.ts'

/** What a section is shown as: its lines of words and chords, its bars, or neither of them (the notes of the lead sheet) */
export type SectionView = 'lines' | 'bars' | 'neither'

export interface CuesInView {
  title: ShownCue[]
  /** By the line, or by the place of the bar among those of the grid: only of what is shown */
  at: Map<number, ShownCue[]>
}

const keysOf = (chords: string[]) =>
  chords.map(chord => chordKey(chord)).filter(key => key !== null)

/**
 * The bar each line of a chart starts in: that of its first chord that is one of the bars'. The chords of the two are the same ones in the same
 * order, but for a few that one of them leaves out, so they are taken together in order, as many as can be. Null for a line with none
 */
export function barsOfLines(lines: ChartLine[], bars: PlacedBar[]): (number | null)[] {
  const inLines = lines.map(line => keysOf(line.segments.map(({ chord }) => chord)))
  const chart = inLines.flat()
  const sheet = bars.flatMap((bar, at) =>
    keysOf(bar.chords.flatMap(({ sheet, text }) => (sheet === undefined ? [] : text))).map(key => ({
      at,
      key,
    }))
  )
  // (the most chords of the two that go together from the ith of one and the jth of the other on)
  const most = Array.from({ length: chart.length + 1 }, () =>
    new Array<number>(sheet.length + 1).fill(0)
  )
  const from = (i: number, j: number) => (most[i] as number[])[j] as number
  const isPair = (i: number, j: number) => chart[i] === sheet[j]?.key
  for (let i = chart.length - 1; i >= 0; i--)
    for (let j = sheet.length - 1; j >= 0; j--)
      (most[i] as number[])[j] = isPair(i, j)
        ? from(i + 1, j + 1) + 1
        : Math.max(from(i + 1, j), from(i, j + 1))

  const found: (number | null)[] = chart.map(() => null)
  for (let i = 0, j = 0; i < chart.length && j < sheet.length; ) {
    if (isPair(i, j)) found[i++] = (sheet[j++] as { at: number }).at
    else if (from(i, j + 1) >= from(i + 1, j)) j++
    else i++
  }
  let next = 0
  return inLines.map(chords => {
    const own = found.slice(next, next + chords.length)
    next += chords.length
    return own.find(bar => bar !== null) ?? null
  })
}

/** The line a bar is in: the last that starts at it or before it */
function lineOfBar(starts: (number | null)[], bar: number): number | null {
  let line: number | null = null
  for (const [index, start] of starts.entries()) if (start !== null && start <= bar) line = index
  return line
}

/**
 * The cues of a section as they are drawn. `bars` are those of its grid, where it has one, and `firstBar` is the bar of the lead sheet that
 * its cues count from
 */
export function cuesInView(
  cues: SectionCues,
  view: SectionView,
  { lines, bars, firstBar }: { lines: ChartLine[]; bars: PlacedBar[]; firstBar: number }
): CuesInView {
  const title = [...cues.title]
  const at = new Map<number, ShownCue[]>()
  const put = (place: number | null, cue: ShownCue) => {
    if (place === null) title.push(cue)
    else at.set(place, [...(at.get(place) ?? []), cue])
  }
  // (only where there is one to take from a view to the other)
  const isCrossing = view === 'bars' ? cues.lines.length : cues.bars.length
  const starts = isCrossing && bars.length ? barsOfLines(lines, bars) : []
  // (a line with nothing in it is not drawn)
  for (const { line, cue } of cues.lines)
    put(
      view === 'lines'
        ? lines[line]?.segments.length
          ? line
          : null
        : view === 'bars'
          ? (starts[line] ?? null)
          : null,
      cue
    )
  for (const { bar, cue } of cues.bars) {
    const index = bars.findIndex(({ measure }) => measure === firstBar + bar)
    if (index < 0 || view === 'neither') put(null, cue)
    else put(view === 'bars' ? index : lineOfBar(starts, index), cue)
  }
  return { title, at }
}
