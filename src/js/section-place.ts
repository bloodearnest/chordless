/**
 * The number a section goes by where what a person chose for it is kept (hidden, its chords only: `song-user-prefs.ts`,
 * `setlist/local-state.ts`). It is the section's place in its chart, but for a chart made from a lead sheet, whose sections say which part
 * of the sheet they are (`{x_chordless_part}`): there it is the part's place on the sheet, whatever order the chart has them in. The
 * charts were once written in that order, and are now in the order the sheet first sings them (`sheet-chart.ts`): what was kept for a
 * section stays with it, on every device, with nothing to move.
 */

/** A part of a lead sheet: the bar its box starts at and its row of words, from 1 */
export interface PartOfSheet {
  bar: number
  row: number
}

/** What `{x_chordless_part: 9/2}` says, or null for what says nothing */
export function readPart(value: string): PartOfSheet | null {
  const [, bar, row] = /^([1-9]\d*)\/([1-9]\d*)$/.exec(value) ?? []
  return bar && row ? { bar: Number(bar), row: Number(row) } : null
}

/**
 * The number of each section of a chart, from the part of the sheet each is. One that is of no part (a person added it), or of one that a
 * section before it is (a person copied it), goes with the section it is written after.
 */
export function placesOf(parts: (PartOfSheet | null | undefined)[]): number[] {
  const seen = new Set<string>()
  let last: PartOfSheet = { bar: 0, row: 0 }
  const placed = parts.map((part, index) => {
    const key = part ? `${part.bar}/${part.row}` : ''
    if (part && !seen.has(key)) last = part
    seen.add(key)
    return { index, ...last }
  })
  placed.sort((a, b) => a.bar - b.bar || a.row - b.row || a.index - b.index)
  const places: number[] = []
  for (const [place, { index }] of placed.entries()) places[index] = place
  return places
}
