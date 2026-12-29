/**
 * The mistakes that were put right on a song's lead sheet (docs/CHART_EDITOR.md, "Fixing a mistake"): what was changed, kept in the sheet itself, so
 * that it can be taken back, and put on again when the sheet is read or the chart is made again. Only chords and words on the notes there are:
 * a change of the notes or the bars is a fork of the sheet, not a fix.
 */
import type { Score, ScoreMeasure } from './score.ts'
import {
  type AddedChordAt,
  type ChangedChart,
  type ChordAt,
  type ChordChange,
  chordId,
  isAdded,
  isSameTime,
  type SheetChanges,
  type SheetChordAt,
  type TracedChart,
} from './sheet-chords.ts'
import type { ShownSyllable, SyllableChange } from './sheet-words.ts'
import { syllableAt, syllableId, withSyllables } from './syllable-marks.ts'

/** The name of the place in a MusicXML file that they are kept in */
export const FIXES_FIELD = 'chordless-fixes'

/** A chord that was put right: when it is played, and what it was */
export interface ChordFix extends SheetChordAt {
  start: number
  from: string
  to: string | null
}

/** A chord that was added, where the sheet has none */
export interface AddedChord extends AddedChordAt {
  to: string
}

/** What is on a note, as it was put right: `was` is what the sheet had there, as it writes it */
export interface SyllableFix extends SyllableChange {
  was: string
}

export interface SheetFixes {
  /** 2 where chords were added: an app that knows only of 1 would take them for the sheet's own */
  v: 1 | 2
  chords: ChordFix[]
  words: SyllableFix[]
  added?: AddedChord[]
  /** How many could not be put on again, as the sheet or the chart has something else there now */
  unfit?: number
}

const isOfSheet = <T extends ChordAt>(at: T): at is T & SheetChordAt => !isAdded(at)

/** How many there are, with those that could not be put on again */
export const countOf = ({ chords, words, added = [], unfit = 0 }: SheetFixes): number =>
  chords.length + words.length + added.length + unfit

/** The sheet as it was before the fixes that are in it */
export function withoutFixes(fixed: Score): Score {
  const { fixes, ...score } = fixed
  if (!fixes) return fixed
  const measures = score.measures.map((measure, bar): ScoreMeasure => {
    const own = fixes.chords.filter(fix => fix.bar === bar).sort((a, b) => a.index - b.index)
    const added = (fixes.added ?? []).filter(each => each.bar === bar)
    if (!own.length && !added.length) return measure
    const chords = measure.chords.filter(
      ({ start, text }) => !added.some(each => isSameTime(each.start, start) && each.to === text)
    )
    // (each is counted as the sheet had them: in order, those before it are back in their places)
    for (const { index, start, from, to } of own)
      chords.splice(index, to === null ? 0 : 1, { ...chords[index], start, text: from })
    return { ...measure, chords }
  })
  const was = new Map(fixes.words.map(fix => [syllableId(fix.at), fix.was]))
  return withSyllables({ ...score, measures }, (now, at) => was.get(syllableId(at)) ?? now)
}

/** The fixes that are in a sheet, as changes of it as it was */
export const changesIn = ({ fixes }: Pick<Score, 'fixes'>): SheetChanges => ({
  chords: [
    ...(fixes?.chords ?? []).map(({ bar, index, to }) => ({ bar, index, to })),
    ...(fixes?.added ?? []),
  ],
  words: (fixes?.words ?? []).map(({ was: _was, ...change }) => change),
})

/** A sheet with changes of it (`score` is as it was), which says what they were */
export function withFixes(
  score: Score,
  { score: changed, changes }: Pick<ChangedChart, 'score' | 'changes'>,
  unfit = 0
): Score {
  const added = changes.chords.filter(isAdded) as AddedChord[]
  const fixes: SheetFixes = {
    v: added.length ? 2 : 1,
    chords: changes.chords.filter(isOfSheet).map(({ bar, index, to }) => {
      const { start, text } = (score.measures[bar] as ScoreMeasure).chords[
        index
      ] as ScoreMeasure['chords'][number]
      return { bar, index, start, from: text, to }
    }),
    words: changes.words.map(change => ({ ...change, was: syllableAt(score, change.at) })),
    ...(added.length ? { added } : {}),
    ...(unfit ? { unfit } : {}),
  }
  return countOf(fixes) ? { ...changed, fixes } : changed
}

/** The words of a list of fixes that are to be put on together, as they were joined or divided */
function groupsOf(words: SyllableFix[]): SyllableFix[][] {
  const groups: SyllableFix[][] = []
  let goesOn = false
  for (const fix of words) {
    if (goesOn) groups.at(-1)?.push(fix)
    else groups.push([fix])
    goesOn = fix.isJoined || fix.wasJoined
  }
  return groups
}

/**
 * The fixes of a sheet, as changes of the same sheet as it is read now (`traced`): those that are of what it still has there. One that it has
 * right by itself is no longer needed, and is left out; the others are counted (`unfit`)
 */
export function refit(
  fixes: SheetFixes,
  score: Score,
  traced: TracedChart
): { changes: SheetChanges; unfit: number } {
  let unfit = fixes.unfit ?? 0
  const chords: ChordChange[] = []
  for (const { bar, index, start, from, to } of fixes.chords) {
    const own = score.measures[bar]?.chords[index]
    if (own?.start === start && own.text === from) chords.push({ bar, index, to })
    else if (!(own?.start === start && own.text === to)) unfit++
  }
  const shown = new Map<string, ShownSyllable[]>()
  const sung = new Set(traced.syllables.map(({ at }) => chordId(traced.chordOn(at))))
  for (const { bar, start, to } of fixes.added ?? []) {
    // (the sheet can have one there by now: the same, or another)
    const own = score.measures[bar]?.chords.filter(each => isSameTime(each.start, start)) ?? []
    if (sung.has(chordId({ bar, start }))) chords.push({ bar, start, to })
    else if (!own.some(({ text }) => text === to)) unfit++
  }
  for (const each of traced.syllables) {
    const id = syllableId(each.at)
    shown.set(id, [...(shown.get(id) ?? []), each])
  }
  const words: SyllableChange[] = []
  for (const group of groupsOf(fixes.words)) {
    const now = group.map(fix => {
      const runs = shown.get(syllableId(fix.at))
      if (!runs || syllableAt(score, fix.at) !== fix.was) return null
      // (a word that is printed once can be shown in two ways, "Oh." and "Oh": the one that was put right)
      const isIt = (run: ShownSyllable) => run.shown === fix.shown && run.isJoined === fix.wasJoined
      return runs.find(isIt) ?? (runs[0] as ShownSyllable)
    })
    if (now.some(run => run === null)) unfit += group.length
    else
      group.forEach(({ at, to, isJoined }, i) => {
        const run = now[i] as ShownSyllable
        if (run.shown !== to || run.isJoined !== isJoined)
          words.push({ at, shown: run.shown, wasJoined: run.isJoined, to, isJoined })
      })
  }
  return { changes: { chords, words }, unfit }
}
