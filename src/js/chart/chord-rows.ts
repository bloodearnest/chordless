/**
 * A line of words with chords over them, set over several lines because it is too long for its width: every word has a place for a chord
 * over it (an empty one where it has none), so that the words on a line sit on the same baseline. The end of a long lyric with no chord
 * over any of its words then has a blank row above it, as tall as a row of chords, which reads as a gap in the chart.
 *
 * Which words are on which line is only known once the line is laid out, so this looks (`collapseEmptyChordRows`): the words of a line
 * that none of the chords is over have their empty places taken away (`no-chords`, which the section's style hides). A word with a chord
 * keeps it, and the words beside one keep theirs.
 */

/** The class of a word on a line with no chord over any of it */
export const NO_CHORDS = 'no-chords'

/** Take the empty chord places from the words of each line of `line` that has no chord, and give them back to those of a line that has */
export function collapseEmptyChordRows(line: HTMLElement): void {
  const rows = new Map<number, HTMLElement[]>()
  for (const unit of line.querySelectorAll<HTMLElement>(':scope > .chord-unit')) {
    // (the words of a line are on one baseline, so their bottoms are level; their tops are not, where one has a chord over it)
    const bottom = Math.round(unit.getBoundingClientRect().bottom)
    rows.set(bottom, [...(rows.get(bottom) ?? []), unit])
  }
  for (const units of rows.values()) {
    const chorded = units.some(unit => unit.querySelector('.chord:not(.chord-empty)'))
    // biome-ignore lint/plugin: which words are on one line is known once they are laid out
    for (const unit of units) unit.classList.toggle(NO_CHORDS, !chorded)
  }
}
