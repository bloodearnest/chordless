/**
 * Where the cues of a line, and of a line of bars, are drawn (docs/CUES.md, "Layout"): at the end of its first row, level with the chords, so that they take no
 * height; and in a row of their own above it where they are too long for that. The first row, as what is at the end of the last is read after
 * the line is sung.
 */

/** The first row of a line as measured, in pixels along it */
export interface CueRow {
  /** How wide the line is */
  width: number
  /** Where its words end, and the last of its chords */
  words: number
  chords: number
  /** The cues can be over the words, in the row the chords are in: else they come after them */
  isOverWords: boolean
}

/** Space between the cues and what they come after */
const GAP = 8

/** How far along the row cues this wide go: past the words, else past the last chord. Null: they do not fit, and go above */
export function placeOnRow(row: CueRow, cue: number): number | null {
  // (nothing of the line is shown: only chords, and they are hidden)
  if (!row.words && !row.chords) return null
  const ends = [Math.max(row.words, row.chords), ...(row.isOverWords ? [row.chords] : [])]
  return ends.map(end => end + GAP).find(x => x + cue <= row.width) ?? null
}

/** Put the cues of a line in their place. All that is measured is before all that is written */
export function placeLineCue(line: HTMLElement): void {
  const cue = line.querySelector<HTMLElement>('.line-cues') as HTMLElement
  // (hidden until now, when it has its place: it would be seen over the chords)
  cue.style.visibility = 'visible'
  // (as it is with no cues: a row made above for them moves nothing along the line)
  line.style.removeProperty('--cue-above')
  cue.classList.remove('wrap')
  const box = line.getBoundingClientRect()
  const units = [...line.querySelectorAll<HTMLElement>('.chord-unit')]
  const bottomOf = (unit: HTMLElement) => Math.round(unit.getBoundingClientRect().bottom)
  const first = units.filter(unit => bottomOf(unit) === bottomOf(units[0] as HTMLElement))
  // (what is hidden is in the page, and has no size)
  const all = (selector: string) =>
    first
      .flatMap(unit => [...unit.querySelectorAll(selector)])
      .map(each => each.getBoundingClientRect())
      .filter(rect => rect.width)
  const chords = all('.chord .chord-text')
  const words = all('.lyrics')
  const endOf = (rects: DOMRect[]) => Math.max(0, ...rects.map(rect => rect.right - box.left))

  const isOverWords = chords.length > 0
  const { width, height } = cue.getBoundingClientRect()
  const x = placeOnRow(
    { width: box.width, words: endOf(words), chords: endOf(chords), isOverWords },
    width
  )
  if (x === null) {
    cue.classList.add('wrap')
    line.style.setProperty('--cue-above', `${cue.getBoundingClientRect().height}px`)
    cue.style.left = '0'
    cue.style.top = '0'
    return
  }
  // (there is one of them: it goes above a line that shows neither)
  const level = (isOverWords ? chords[0] : words[0]) as DOMRect
  const top = level.top - box.top + (level.height - height) / 2
  cue.style.left = `${x}px`
  cue.style.top = `${Math.max(0, top)}px`
}

/** The most lines a cue over a bar is set in beside the next bar's, before it is given a row of its own */
const MOST_LINES = 2

/** Give those cues over a line of bars that are too long for the room before the next one a row of their own, above the others */
export function stackBarCues(row: HTMLElement): void {
  const cues = [...row.querySelectorAll<HTMLElement>(':scope > span')]
  for (const cue of cues) {
    cue.style.gridRow = ''
    cue.classList.remove('own-row')
  }
  const line = Number.parseFloat(getComputedStyle(row).lineHeight)
  const long = cues
    .slice(0, -1)
    .filter(cue => cue.getBoundingClientRect().height > (MOST_LINES + 0.5) * line)
  if (!long.length) return
  for (const [i, cue] of long.entries()) {
    cue.classList.add('own-row')
    cue.style.gridRow = String(i + 1)
  }
  for (const cue of cues) if (!long.includes(cue)) cue.style.gridRow = String(long.length + 1)
}
