/**
 * A chart made from a lead sheet alone (`docs/DERIVED_CHARTS.md`): the sheet's sections, each verse of
 * each as lines of words with the chords over the words they fall on. Nothing here reads stored data or
 * the SongSelect chart: the same score always gives the same chart, so two devices agree.
 *
 * (A version number for the generator comes with storing the chart: the plan, slice 1, `docs/DERIVED_CHARTS.md`.)
 */
import { isSungNote, type Score, type ScoreMeasure, type ScoreNote } from '../score/score.ts'
import {
  barsByPass,
  type CodaWords,
  codaWords,
  goesThrough,
  playOrder,
  playSteps,
  type SheetSection,
  sheetSections,
} from '../score/score-structure.ts'

/** A word (or syllable) of a line, with the chords it begins on (`''` for none) */
export interface DerivedWord {
  chord: string
  text: string
  /** How many of its chords, the last of them, are of the next box's first bar, where its word ends: that section has them too */
  shared?: number
}

export interface DerivedSection {
  /** The sheet's name for the section (`''` where it has none) */
  name: string
  /** Which verse this is of the section's lyrics (1-based), or 0 when there is one or none */
  verse: number
  /** The box of the sheet it is (an index into `sheetSections`), and its row of words there: a part of the form (`SheetPart`) */
  box: number
  row: number
  lines: DerivedWord[][]
  /** Whether it has words: a section that has none is its chords, in one line */
  lyrical: boolean
  /** How many of its last words lead back into the repeat: they are in an ending that goes back, after a rest */
  leadsBack?: number
  /** The chords played after its last word, about four bars to a line: only where the sheet is read to be drawn (`forDrawing`) */
  after?: string[][]
  /**
   * The bars it is, as indices into the score's measures, in the order they are written: its box's own that its row plays, and the one before or
   * after them where a chord of it is in its pickup, or under the end of its last word
   */
  bars: number[]
}

/** A part of the sheet: a box (an index into `sheetSections`) and its row of words */
export interface SheetRow {
  box: number
  row: number
}

const EPS = 1e-6

/** The bars to a line of chords with no words, where the sheet is read to be drawn */
const CHORD_LINE_BARS = 4

/** The least silence (in beats) before words that lead into the next section: shorter where no row of words sings the bar they are in */
const LEAD_IN_REST = 1
const UNSUNG_REST = 0.5

/** A silence this long (in beats) after a word is the end of a phrase: a shorter one, of a beat, is a breath */
const PHRASE_END = 2

/** The most words a line has before it costs more */
const MOST_WORDS = 10

/** The item at an index that is known to be there (the lint rule forbids `!`; an index out of range is a bug here) */
function item<T>(items: ArrayLike<T>, i: number): T {
  return items[i] as T
}

/** A word to be put on a line: where the sheet has it */
interface Token {
  measure: number
  /** The bar it is sung in, for counting bars to a line: a pickup is sung in the bar after the measure it is written in */
  bar: number
  at: number
  text: string
  /** The syllable carries on into the next (a hyphen on the sheet) */
  join: boolean
  /** How long the note is, in beats */
  length: number
  /** The silence before the next word, in beats (0 where it follows on, or there is none) */
  silence: number
  chord?: string
  shared?: number
}

/** The part of a measure a section reads: from `from` to before `to` (beats) */
interface Window {
  index: number
  from: number
  to: number
  pickup?: boolean
  /** The end of a word that began in this measure: only a pass that plays it sings that end */
  begunIn?: number
  /** Where its chords start, if that is before where its words do (a measure that begins with the end of the section before's last word) */
  chordFrom?: number
}

interface Pickup {
  index: number
  at: number
}

/** The end of a word that began in another section: up to where in a section's first measure, and the measure it began in */
interface Tail extends Pickup {
  begunIn: number
}

const sungNotes = (m: ScoreMeasure): ScoreNote[] =>
  m.voices
    .flat()
    .filter(isSungNote)
    .sort((a, b) => a.start - b.start)

/** The numbers of the ending a measure is under (none if it is under none) */
const endingNumbers = (m: ScoreMeasure): number[] => m.ending?.label.split(',').map(Number) ?? []

/** The rows of words that some measures have */
const rowsIn = (measures: ScoreMeasure[]): number =>
  Math.max(
    0,
    ...measures
      .flatMap(sungNotes)
      .map(({ syllables }) => syllables.findLastIndex(syllable => syllable.trim()) + 1)
  )

/**
 * The row of a measure that has the words of a verse (0 is the first), of so many. It is the verse's own, but in an ending for some of the times
 * through ("2,3") that has a row for each of them, and no more: its first is then for the first of those, whichever verse that is. (Man Of Sorrows: the
 * rows "thorns" and "tree" are the 2nd verse's last word and the 3rd's.) Only where each time through is a verse of its own: Spirit Break Out sings
 * two three times, and the rows of its "2,3" are the two
 */
function rowOf(measures: ScoreMeasure[], index: number, verse: number, verses: number): number {
  const label = item(measures, index).ending?.label
  const nums = endingNumbers(item(measures, index))
  const nth = nums.indexOf(verse + 1)
  if (nth < 0 || Math.max(...nums) > verses) return verse
  // (all of the ending's bars: one of them can have a word that every verse sings)
  let [from, to] = [index, index + 1]
  while (measures[from - 1]?.ending?.label === label) from--
  while (measures[to]?.ending?.label === label) to++
  return rowsIn(measures.slice(from, to)) === nums.length ? nth : verse
}

/** Whether the measure is in a numbered ending that is not the first (the verses after the first play it) */
function laterEnding(m: ScoreMeasure): boolean {
  const nums = endingNumbers(m)
  return nums.length > 0 && Math.min(...nums) > 1
}

/**
 * Whether the music goes back after a measure, and does not leave the section there: it is under a numbered ending that is not the last of its group. But
 * for one that the next section follows, with nothing that sends it back, after one that is for a later time too: Holy Forever's chorus goes back after its
 * "1,3", and on after its 2
 */
function staysInRepeat(measures: ScoreMeasure[], i: number): boolean {
  const { barline, directions } = item(measures, i)
  const nums = endingNumbers(item(measures, i))
  if (!nums.length || nums.includes(topEnding(measures, i))) return false
  const goesBack =
    barline === 'repeat-end' ||
    directions.some(({ kind }) => kind === 'da-capo' || kind === 'da-segno')
  return goesBack || !measures[i + 1]?.section || Boolean(measures[i + 1]?.ending)
}

/** The highest ending number of the bracket group a measure is in */
function topEnding(measures: ScoreMeasure[], i: number): number {
  let top = 0
  for (let k = i; measures[k]?.ending; k++) top = Math.max(top, ...endingNumbers(item(measures, k)))
  for (let k = i - 1; measures[k]?.ending; k--)
    top = Math.max(top, ...endingNumbers(item(measures, k)))
  return top
}

/** Whether a pass of a repeat (from 1) plays this measure: a numbered ending is for its own passes, the last for the rest */
function playsIn(measures: ScoreMeasure[], i: number, pass: number): boolean {
  const nums = endingNumbers(item(measures, i))
  if (!nums.length) return true
  if (nums.includes(pass)) return true
  const top = topEnding(measures, i)
  return pass > top && nums.includes(top)
}

/**
 * Where a pickup into the next section starts in the last measure of one: the first note after a silence (of a beat or more: a rest,
 * or time with no note) after which only notes follow, if they have words
 */
function pickupAt(m: ScoreMeasure, least: number): number | null {
  const events = m.voices
    .flat()
    .filter(e => !e.cue || isSungNote(e))
    .sort((a, b) => a.start - b.start)
  const notes = sungNotes(m)
  let end = 0
  for (const n of notes) {
    const after = events.filter(e => e.start >= n.start - EPS)
    const silent = n.start - end >= least - EPS
    end = n.start + n.duration
    if (!silent || !after.every(e => e.kind === 'note')) continue
    return after.some(e => e.kind === 'note' && e.syllables.some(x => x.trim())) ? n.start : null
  }
  return null
}

/** Where the words of a measure start, if the last of them is not finished in it */
function unfinishedAt(m: ScoreMeasure): number | null {
  const worded = sungNotes(m).filter(e => e.syllables.some(s => s.trim()))
  return worded.at(-1)?.syllables.some(s => s.trim().endsWith('-')) ? item(worded, 0).start : null
}

/** The last syllables, where they lead back into the repeat: they are in an ending that goes back, after a rest */
function tokensBack(measures: ScoreMeasure[], tokens: Token[]): Token[] {
  const { measure } = tokens.at(-1) as Token
  const m = item(measures, measure)
  const at = m.ending && m.barline === 'repeat-end' ? pickupAt(m, LEAD_IN_REST) : null
  return at === null ? [] : tokens.filter(t => t.measure === measure && t.at >= at - EPS)
}

/**
 * Whether the syllables that lead back into the repeat are the last of the pickup the section begins with, which has them already: "And I stand" the
 * first time, and "I stand" again (I Stand In Awe)
 */
function repeatsPickup(back: Token[], tokens: Token[], pickup: Window | undefined): boolean {
  if (!back.length || !pickup) return false
  const lettersOf = ({ text, join }: Token) =>
    `${text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')}${join ? '-' : ''}`
  const opening = tokens.filter(t => t.measure === pickup.index).slice(-back.length)
  return (
    opening.length === back.length &&
    opening.every((t, i) => lettersOf(t) === lettersOf(item(back, i)))
  )
}

/** Whether the last word sung before a point is not finished there (its syllable ends in a hyphen), so what follows is its end, not a lead-in */
function continuesWord(measures: ScoreMeasure[], from: number, index: number, at: number): boolean {
  for (let i = index; i >= from; i--) {
    const notes = sungNotes(item(measures, i)).filter(e => i < index || e.start < at - EPS)
    const last = notes.reverse().find(e => e.syllables.some(s => s.trim()))
    if (last) return last.syllables.some(s => s.trim().endsWith('-'))
  }
  return false
}

/**
 * Where the end of the last word of the section before is, in the first measure of a section (`from`): the box of a section can
 * begin in the middle of a word ("con-" at the end of one, "trol." in the first measure of the next). Its notes are the section
 * before's; the measure's chords are the new section's as well.
 */
function tailAt(
  measures: ScoreMeasure[],
  from: number,
  before: number,
  pickup: Pickup | null
): Tail | null {
  const first = item(measures, from)
  let open = false
  let begunIn = from
  for (let i = from - 1; i >= before; i--) {
    // (the notes of a pickup into this section are this section's, and their end is not the end of the word before it)
    const last = sungNotes(item(measures, i))
      .filter(e => !(pickup && pickup.index === i && e.start >= pickup.at - EPS))
      .reverse()
      .find(e => e.syllables.some(s => s.trim()))
    if (last) {
      open = last.syllables.some(s => s.trim().endsWith('-'))
      begunIn = i
      break
    }
  }
  if (!open) return null
  let end = 0
  for (const e of sungNotes(first)) {
    // (a note with a word of its own of the same verse as the one being finished is where the tail stops. One with none holds the syllable
    // before it, over the bar line maybe, and the word is as finished as it was)
    if (e.syllables.some(s => s.trim())) {
      if (!open) break
      open = e.syllables.some(s => s.trim().endsWith('-'))
    }
    end = e.start + e.duration
  }
  return end > 0 ? { index: from, at: end, begunIn } : null
}

/** A verse that ends in the coda: the box it is in, its row, and the coda's bars */
interface CodaVerse {
  box: number
  row: number
  bars: number[]
}

/**
 * The verse that a coda finishes: the last row of a box that the coda is jumped to from, which has no words where the other rows go on ("before
 * the veil", and in the coda "the throne": Cornerstone's third verse). The coda is only the end of a line, and is of no other section
 */
function codaVerseOf(
  measures: ScoreMeasure[],
  secs: SheetSection[],
  coda: CodaWords | null
): CodaVerse | null {
  if (!coda || coda.said || !coda.others) return null
  const box = secs.findIndex(({ from, to }) => coda.left >= from && coda.left < to)
  const { from, to } = item(secs, box)
  const row = rowsIn(measures.slice(from, coda.left + 1)) - 1
  const after = rowsIn(measures.slice(coda.left + 1, to))
  // (a coda with a box of its own is a section)
  const isBox = secs.some(sec => sec.from === coda.coda)
  if (row < 1 || !after || after > row || isBox) return null
  const end = secs.find(sec => sec.from > coda.coda)?.from ?? measures.length
  const bars = measures.flatMap((_, i) => (i >= coda.coda && i < end ? [i] : []))
  return { box, row, bars }
}

function windowsOf(
  measures: ScoreMeasure[],
  pickupIn: Pickup | null,
  pickupOut: Pickup | null,
  tailIn: Tail | null,
  tailOut: Tail | null,
  coda: CodaWords | null,
  codaVerse: CodaVerse | null,
  codaEnd: number,
  home: number[],
  section: number
): Window[] {
  const out: Window[] = []
  if (pickupIn) out.push({ index: pickupIn.index, from: pickupIn.at, to: Infinity, pickup: true })
  measures.forEach((_, i) => {
    if (home[i] !== section) return
    // (the coda is the end of a verse, which has it: codaVerseOf)
    if (codaVerse?.bars.includes(i)) return
    // (what a coda says that the section it is jumped to from goes on with is that one's, chords and all: "have Your way in me", and in the coda again. One with
    // other chords is a section, and has its words)
    const said = coda && i >= coda.coda && coda.chords !== 'other' ? coda.said : null
    const isSame = coda?.chords === 'same' && i >= coda.coda
    if (isSame && !coda.others && i < codaEnd) return
    if (isSame && said && i < said.bar) return
    const isSaid = said && i <= said.bar
    const begun = isSaid
      ? said.bar === i
        ? said.at
        : Number.POSITIVE_INFINITY
      : tailIn?.index === i
        ? tailIn.at
        : null
    out.push({
      index: i,
      from: begun ?? 0,
      ...(begun === null || (isSaid && isSame) ? {} : { chordFrom: 0 }),
      to: pickupOut && pickupOut.index === i ? pickupOut.at : Infinity,
    })
  })
  if (tailOut) out.push({ index: tailOut.index, from: 0, to: tailOut.at, begunIn: tailOut.begunIn })
  return out
}

/** The fewest bars in a row that have only the first row's words for them to be every row's: one alone is a word the others leave out */
const SHARED_BARS = 2

/**
 * The bars whose words are written once, under the first row, for this row to sing as well: a phrase the verses end with alike, which
 * the sheet does not write again
 */
function sharedBars(measures: ScoreMeasure[], windows: Window[], row: number): Set<number> {
  const shared = new Set<number>()
  let run: number[] = []
  const finish = () => {
    if (run.length >= SHARED_BARS) for (const index of run) shared.add(index)
    run = []
  }
  for (const w of windows) {
    const syllables = sungNotes(item(measures, w.index))
      .filter(e => e.start >= w.from - EPS && e.start < w.to - EPS)
      .map(e => e.syllables)
    // (a bar with no words at all neither ends a phrase nor is one)
    if (!syllables.some(each => each.some(s => s.trim()))) continue
    const once = syllables.every(each => each.slice(1).every(s => !s.trim()))
    if (row > 0 && once) run.push(w.index)
    else finish()
  }
  finish()
  return shared
}

/** The windows a pass of the box's repeat plays */
const inPass = (measures: ScoreMeasure[], windows: Window[], pass: number): Window[] =>
  windows.filter(w => w.pickup || playsIn(measures, w.begunIn ?? w.index, pass))

/** The words of a row in the windows it plays; `shared` are the bars it sings with the first row's words (`sharedBars`) */
function tokensOf(
  measures: ScoreMeasure[],
  windows: Window[],
  row: number,
  shared: Set<number> | null = null
): Token[] {
  const tokens: Token[] = []
  const verses = rowsIn(windows.map(w => item(measures, w.index)).filter(({ ending }) => !ending))
  for (const [place, w] of windows.entries()) {
    const m = item(measures, w.index)
    const notes = sungNotes(m)
    // (the words that lead into a section are in its own rows, though they are printed in an ending of the one before)
    const line = w.pickup ? row : rowOf(measures, w.index, row, verses)
    // (a numbered ending with no words of its own for this verse shares the first it has, and so does the end of a word in the next box,
    // whose rows are its own)
    const own =
      m.ending || w.begunIn !== undefined || shared?.has(w.index)
        ? notes.some(e => (e.syllables[line] ?? '').trim())
        : true
    for (const e of notes) {
      if (e.start < w.from - EPS || e.start >= w.to - EPS) continue
      const s = (own ? e.syllables[line] : e.syllables.find(x => x.trim())) ?? ''
      if (!s.trim()) continue
      tokens.push({
        measure: w.index,
        bar: w.pickup ? place + 1 : place,
        at: e.start,
        length: e.duration,
        silence: 0,
        text: s.replace(/-$/, ''),
        join: s.endsWith('-'),
      })
    }
  }
  // (the silence after each word: a rest of a beat or more is the end of a phrase. Time is as the row is sung: an ending it does not play
  // takes none, so a word that begins before the endings and ends in the 2nd is not cut in two)
  const base: number[] = []
  windows.reduce((total, w) => {
    base[w.index] = total
    return total + item(measures, w.index).length
  }, 0)
  tokens.forEach((t, k) => {
    const next = tokens[k + 1]
    if (!next) return
    const here = item(base, t.measure) + t.at
    t.silence = item(base, next.measure) + next.at - (here + t.length)
  })
  // (a sheet that writes a verse as "(2. The Father's ..." closes the bracket on the first word: it is the number's, not the word's)
  // (nor is one on part of a word, "(over the ri)ver": words that are sung over the end of the section before)
  tokens.forEach((t, k) => {
    if (!t.join || !t.text.endsWith(')')) return
    const open = tokens.slice(0, k + 1).findLast(each => each.text.includes('('))
    if (!open) return
    t.text = t.text.slice(0, -1)
    open.text = open.text.replace('(', '')
  })
  const first = tokens[0]
  if (first?.text.includes(')') && !first.text.includes('('))
    first.text = first.text.replace(/\)/g, '')
  // (or on a later word, or in it, "(2. You are) beautiful", "(I will pro)claim": the number and its "(" are not among the words, so nothing opens it)
  const closing = tokens.findIndex(t => t.text.includes(')'))
  const closed = tokens[closing]
  if (closed && !tokens.slice(0, closing + 1).some(t => t.text.includes('(')))
    closed.text = closed.text.replace(')', '')
  return tokens
}

/**
 * The measures with each ending as far as the repeat sign it goes back at: a sheet can mark a 1st ending over its first bar only, and leave its bracket
 * open, with more bars before the sign and the 2nd (Forever (We Sing Hallelujah): its second verse ended "for curse upon Him", for "forever broken")
 */
function withWholeEndings(measures: ScoreMeasure[]): ScoreMeasure[] {
  const whole = [...measures]
  measures.forEach((next, i) => {
    if (!next.ending?.start || measures[i - 1]?.barline !== 'repeat-end') return
    const marked = measures.findLastIndex((m, at) => at < i && (m.ending || m.repeatStart))
    const ending = measures[marked]?.ending
    if (!ending || ending.closed || ending.label === next.ending.label) return
    for (let at = marked + 1; at < i; at++)
      whole[at] = { ...(measures[at] as ScoreMeasure), ending: { ...ending, start: false } }
  })
  return whole
}

/** The sections of the sheet to read: a pickup before the first named section belongs to that section */
function sectionsOf(score: Score): SheetSection[] {
  const secs = sheetSections(score)
  const first = secs[0]
  if (secs.length > 1 && first && first.name === '' && first.to - first.from <= 1) {
    const m = item(score.measures, first.from)
    if (m.length < (m.beats * 4) / m.beatType - EPS) {
      item(secs, 1).from = first.from
      secs.shift()
    }
  }
  return secs
}

/** The section each measure is read in: a later numbered ending is in the section its group begins in */
function homeOf(measures: ScoreMeasure[], secs: SheetSection[]): number[] {
  const home = measures.map((_, i) => secs.findIndex(s => i >= s.from && i < s.to))
  measures.forEach((m, i) => {
    if (!laterEnding(m)) return
    let g = i
    while (g > 0 && item(measures, g - 1).ending) g--
    home[i] = item(home, g)
  })
  return home
}

/**
 * What a line of this many bars costs. Lines of 2, 4 or 8 bars are the more usual, so a line of 1, 3, 5 or 7 costs a little more; this
 * is a light preference, not a rule: scored against the lines of 137 SongSelect charts, a strong one made them agree less, and
 * a light one (this) slightly more. A line of more than 8 bars is too long to see at a glance.
 */
function barCost(bars: number): number {
  if (bars === 2 || bars === 4) return 0
  if (bars === 8) return 2
  return bars > 8 ? 12 : 2
}

/** What a line of this many words costs: a line is read at a glance, and about ten words is the most it takes */
function wordsCost(words: number): number {
  return words > MOST_WORDS ? (words - MOST_WORDS) * 2 : 0
}

/** Whether a line may end after a word, and what it costs to end it there (0 at a sentence's end or a long rest, 1 at a comma or a breath) */
function breakCost(t: Token): number | null {
  if (t.join) return null
  if (/[.?!;:]$/.test(t.text) || t.silence >= PHRASE_END - EPS) return 0
  if (/,$/.test(t.text) || t.silence >= 1 - EPS) return 1
  return null
}

/**
 * The words of a verse in lines. A line ends after a sentence's end, a long rest, a comma or a breath, and which of those the lines end
 * at is chosen over the whole verse, for lines of 2, 4 or 8 bars (`barCost`): a phrase that is an odd number of bars goes with the one
 * next to it, and one that is long is broken at its best place.
 */
function linesOf(tokens: Token[]): DerivedWord[][] {
  const n = tokens.length
  // (a line is tokens i..j: its bars are from the first's to where the next line's first is, and a last line to the end of its last)
  const startBar = (i: number) => item(tokens, i).bar
  const endBar = (j: number) => (j + 1 < n ? item(tokens, j + 1).bar : item(tokens, j).bar + 1)
  const ends = tokens.map((t, j) => (j === n - 1 ? 0 : breakCost(t)))
  const best: number[] = []
  const from: number[] = []
  for (let j = 0; j < n; j++) {
    const own = ends[j]
    if (own === null || own === undefined) continue
    let low = Number.POSITIVE_INFINITY
    for (let i = 0; i <= j; i++) {
      const before = i === 0 ? 0 : best[i - 1]
      if (before === undefined) continue
      const words = tokens.slice(i, j + 1).filter(t => !t.join).length
      const bars = Math.max(1, endBar(j) - startBar(i))
      const cost = before + barCost(bars) + own + (words < 2 ? 4 : 0) + wordsCost(words)
      if (cost < low) {
        low = cost
        best[j] = cost
        from[j] = i
      }
    }
  }
  const lines: DerivedWord[][] = []
  for (let j = n - 1; j >= 0; ) {
    const i = item(from, j)
    lines.unshift(
      tokens.slice(i, j + 1).map(t => ({
        chord: t.chord ?? '',
        text: t.text + (t.join ? '' : ' '),
        ...(t.shared ? { shared: t.shared } : {}),
      }))
    )
    j = i - 1
  }
  return lines
}

/** The chords of a window, in order, each with the bar it is in */
const chordsIn = (measures: ScoreMeasure[], windows: Window[]) =>
  windows.flatMap(w =>
    item(measures, w.index)
      .chords.filter(c => c.start >= (w.chordFrom ?? w.from) - EPS && c.start < w.to - EPS)
      .map(c => ({ index: w.index, start: c.start, text: c.text }))
  )

/** The bars of a section's windows (`DerivedSection.bars`): one of the box before or after it, with its pickup or the end of its last word, only where a chord of it is in that */
const barsIn = (measures: ScoreMeasure[], windows: Window[], isOwn: (bar: number) => boolean) => [
  ...new Set(
    windows.filter(w => isOwn(w.index) || chordsIn(measures, [w]).length > 0).map(w => w.index)
  ),
]

/** Chords with no words, about four bars of them to a line */
function chordLines(windows: Window[], chords: { index: number; text: string }[]): string[][] {
  const lines = new Map<number, string[]>()
  // (bars are counted as they are played: an ending that is not played is none)
  const bars = [...new Set(windows.map(w => w.index))]
  const first = bars.indexOf(chords[0]?.index as number)
  for (const chord of chords) {
    const line = Math.floor((bars.indexOf(chord.index) - first) / CHORD_LINE_BARS)
    lines.set(line, [...(lines.get(line) ?? []), chord.text])
  }
  return [...lines.values()]
}

/**
 * The chart of a lead sheet, section by section. A row of words is read with the ending of its own pass (the second row with the 2nd
 * ending); `lastRowLastPass` reads a box's last row with its last ending instead, where it has more endings than rows: Indescribable's
 * CHORUS 1 & 2 has two rows and three endings, its first row sung the first and second time, its second (Chorus 2) the third.
 *
 * `forDrawing` is every part of the sheet a structure may sing, and reads the sheet to show it to people who play from it, not to
 * compare it with a chart: chords after the last word are kept (`after`), words written once, under the first row, are sung by every
 * row, and a box named for two sections with one row of words ("CHORUS 1 & 2") is read once for each, the bars the sheet plays each
 * time it comes to it. Only those parts are made.
 */
export function deriveSections(
  score: Score,
  options: { lastRowLastPass?: boolean; forDrawing?: SheetRow[] } = {}
): DerivedSection[] {
  const out: DerivedSection[] = []
  const ms = withWholeEndings(score.measures)
  const secs = sectionsOf(score)
  const drawing = options.forDrawing
  const order = playOrder(score)
  const steps = drawing ? playSteps(score, order) : []
  // (a lone pickup before the first box was taken into it: the boxes are still counted as the sheet has them)
  const taken = sheetSections(score).length - secs.length
  const coda = codaWords(score)
  const codaVerse = codaVerseOf(ms, secs, coda)
  /** The bar after the coda's last: the next box */
  const codaEnd = secs.find(({ from }) => coda && from > coda.coda)?.from ?? ms.length
  const home = homeOf(ms, secs)
  /** The passes a box is read for, from 1 */
  const passesOf = (k: number): number[] => {
    const own = ms.filter((_, i) => home[i] === k)
    const read =
      drawing?.filter(part => part.box === k + taken).map(part => part.row + 1) ??
      own.flatMap((_, i) => (i < rowsIn(own) ? [i + 1] : []))
    const top = Math.max(0, ...own.flatMap(endingNumbers))
    return options.lastRowLastPass && top ? [...read, top] : read
  }
  // the pickup into each section: in the last measure of the one before it
  const pickups = secs.map((s, k): Pickup | null => {
    if (k === 0) return null
    const last = s.from - 1
    // (an ending that is not the last of its brackets goes back to repeat: the lead-in under the last leaves the section)
    if (staysInRepeat(ms, last)) return null
    // (nor does what is printed before a coda lead into it: the music goes back from there, and comes to the coda by a jump)
    if (s.from === coda?.coda) return null
    // (a 2nd ending that no row of the section before sings, as it has the one: its words into this one would be in neither)
    const read = drawing?.filter(part => part.box === k - 1 + taken).map(part => part.row + 1)
    if (read && options.lastRowLastPass) read.push(topEnding(ms, last))
    const unsung = read?.length && !read.some(pass => playsIn(ms, last, pass))
    // (or it has the start of a word that this one ends, with no rest before: There Is No Striving's INTRO has "There is no striv-" in its 2nd ending)
    const at =
      pickupAt(item(ms, last), unsung ? UNSUNG_REST : LEAD_IN_REST) ??
      (unsung ? unfinishedAt(item(ms, last)) : null)
    if (at === null) return null
    return continuesWord(ms, item(secs, k - 1).from, last, at) ? null : { index: last, at }
  })
  // the end of a word that the section before began, in the first measure of each
  const tails = secs.map((sec, k) => {
    const prev = secs[k - 1]
    const tail = prev ? tailAt(ms, sec.from, prev.from, pickups[k] ?? null) : null
    // (nobody has the start of it: its end stays where it is)
    return tail && passesOf(k - 1).some(pass => playsIn(ms, tail.begunIn, pass)) ? tail : null
  })
  secs.forEach((sec, k) => {
    const box = k + taken
    const isOwn = (bar: number) => home[bar] === k
    const windows = windowsOf(
      ms,
      pickups[k] ?? null,
      pickups[k + 1] ?? null,
      tails[k] ?? null,
      tails[k + 1] ?? null,
      coda,
      codaVerse,
      codaEnd,
      home,
      k
    )
    const count = Math.max(
      0,
      ...windows.flatMap(w => sungNotes(item(ms, w.index)).map(e => e.syllables.length))
    )
    const verses: number[] = []
    for (let r = 0; r < count; r++)
      if (tokensOf(ms, inPass(ms, windows, r + 1), r).length) verses.push(r)
    const wanted = drawing?.filter(part => part.box === box).map(part => part.row)
    if (!verses.length) {
      const chords = chordsIn(ms, windows)
      const lines = drawing ? chordLines(windows, chords) : [chords.map(c => c.text)]
      // (a section that has no words and no chords is nothing: a pickup that was taken by the one it leads into)
      if (chords.length && (!wanted || wanted.includes(0)))
        out.push({
          name: sec.name,
          verse: 0,
          box,
          row: 0,
          lines: lines.map(line => line.map(chord => ({ chord, text: '' }))),
          lyrical: false,
          bars: barsIn(ms, windows, isOwn),
        })
      return
    }
    // (the highest ending in the box, the last pass, which its last row is read with where asked and it has more endings than rows)
    const top = Math.max(0, ...windows.flatMap(w => endingNumbers(item(ms, w.index))))
    const lastPass = options.lastRowLastPass && top > verses.length ? top : 0
    const lastRow = verses.at(-1)
    // (one row of words for two parts: each part is a time the sheet plays the box, with that row's words)
    const goes =
      verses.length === 1 && wanted?.some(row => row > (lastRow as number))
        ? goesThrough(steps, box)
        : null
    const passOf = (r: number) => (lastPass && r === lastRow ? lastPass : r + 1)
    // (a pass that goes back at an ending never comes to the bars after the endings: What A Beautiful Name's Chorus 2 sings its last line
    // again there, and its Chorus 1 does not. They are the words of the rows that do come to them, though they are written once)
    const passes = barsByPass(steps, box, sec.from)
    const endings = ms.findIndex((m, i) => i >= sec.from && i < sec.to && m.ending)
    // (as far as the next repeat, which is gone through from its own first time)
    const again = ms.findIndex((m, i) => i > endings && m.repeatStart)
    const until = endings < 0 ? 0 : again < 0 ? sec.to : Math.min(again, sec.to)
    const afterEndings = (w: Window) =>
      w.index > endings && w.index < until && !item(ms, w.index).ending
    const comesTo = (r: number, w: Window) => passes.get(passOf(r))?.has(w.index)
    /** Whether a bar after the endings is another row's, and not this one's */
    const isOthers = (r: number, w: Window) =>
      passes.has(passOf(r)) && !comesTo(r, w) && wanted?.some(other => comesTo(other, w))
    /**
     * Whether a bar after the endings follows one that goes back in the middle of a word: that word is finished where the repeat starts, and not here
     * ("Christ a-", to the chorus's "lone", and after the endings the "all" of its last "Lord of all": Cornerstone's INTERLUDE)
     */
    const isAfterBack = (r: number, w: Window) => {
      if (!afterEndings(w) || !passes.has(passOf(r)) || comesTo(r, w)) return false
      const back = ms.flatMap((m, i) =>
        i < w.index && home[i] === k && m.barline === 'repeat-end' && playsIn(ms, i, passOf(r))
          ? sungNotes(m).slice(-1)
          : []
      )
      return back
        .slice(-1)
        .some(({ syllables }) => syllables.some(each => each.trim().endsWith('-')))
    }
    /** The windows a row plays */
    const played = (r: number) => {
      const go = goes?.[r]
      const pass = inPass(ms, windows, passOf(r))
      if (codaVerse?.box === k && codaVerse.row === r)
        return [
          ...pass.filter(w => w.index <= (coda as CodaWords).left),
          // (but for the pickup in it into the next section)
          ...codaVerse.bars.map((index): Window => {
            const into = pickups.find(each => each?.index === index)
            return { index, from: 0, to: into?.at ?? Number.POSITIVE_INFINITY }
          }),
        ]
      if (!go)
        return pass
          .filter(w => !(afterEndings(w) && isOthers(r, w)))
          .map(w => (isAfterBack(r, w) ? { ...w, from: Infinity, chordFrom: w.from } : w))
      // (a bar of another box, the pickup into this one or the end of its last word, is in no go of this one)
      return windows.filter(w =>
        w.pickup || w.index < sec.from || w.index >= sec.to
          ? pass.includes(w)
          : go.some(([from, to]) => w.index >= from && w.index < to)
      )
    }
    for (const r of [...new Set(wanted ?? verses)].sort((a, b) => a - b)) {
      const mine = played(r)
      const row = goes ? (lastRow as number) : r
      const shared = drawing ? sharedBars(ms, mine, row) : new Set<number>()
      for (const w of mine) if (afterEndings(w) && comesTo(r, w)) shared.add(w.index)
      // (the coda's words are written once, under the first row)
      if (codaVerse?.box === k && codaVerse.row === r)
        for (const bar of codaVerse.bars) shared.add(bar)
      const tokens = tokensOf(ms, mine, row, shared)
      if (!tokens.length) continue
      const back = tokensBack(ms, tokens)
      // (only where the box is one section: with more rows of words they can be the start of another verse, and a row that is read for two sections
      // may be told apart by them. Their chords are played after the last word)
      const isAgain =
        drawing &&
        verses.length === 1 &&
        !goes &&
        repeatsPickup(
          back,
          tokens,
          mine.find(w => w.pickup)
        )
      if (isAgain) tokens.splice(-back.length)
      const leadsBack = isAgain ? 0 : back.filter(t => !t.join).length
      const after: ReturnType<typeof chordsIn> = []
      for (const c of chordsIn(ms, mine)) {
        // (the chord goes on the first word at or after it)
        const at = tokens.find(
          t => t.measure > c.index || (t.measure === c.index && t.at >= c.start - EPS)
        )
        if (at) {
          at.chord = at.chord ? `${at.chord} ${c.text}` : c.text
          if (c.index === tails[k + 1]?.index) at.shared = (at.shared ?? 0) + 1
        } else after.push(c)
      }
      out.push({
        name: sec.name,
        verse: (wanted ?? verses).length > 1 ? r + 1 : 0,
        box,
        row: r,
        lines: linesOf(tokens),
        lyrical: true,
        bars: barsIn(ms, mine, isOwn),
        ...(leadsBack ? { leadsBack } : {}),
        ...(drawing && after.length ? { after: chordLines(mine, after) } : {}),
      })
    }
  })
  return out
}

/** The sections as ChordPro text: a `{comment:}` for each, then its lines with the chords in brackets */
export function toChordPro(sections: DerivedSection[]): string {
  return sections
    .map(s => {
      // (words with no name over them are a verse)
      const head = `{comment: ${s.name || (s.lyrical ? 'Verse' : 'Section')}${s.verse ? ` ${s.verse}` : ''}}`
      const body = s.lines
        .map(l =>
          l
            .map(
              x =>
                (x.chord
                  ? x.chord
                      .split(' ')
                      .map(c => `[${c}]`)
                      .join('')
                  : '') + x.text
            )
            .join('')
            .trim()
        )
        .join('\n')
      return `${head}\n${body}\n`
    })
    .join('\n')
}

/** The ChordPro chart of a lead sheet */
export function deriveChordPro(score: Score): string {
  return toChordPro(deriveSections(score))
}
