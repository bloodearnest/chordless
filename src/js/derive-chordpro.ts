/**
 * A chart made from a lead sheet alone (`docs/DERIVED_CHARTS.md`): the sheet's sections, each verse of
 * each as lines of words with the chords over the words they fall on. Nothing here reads stored data or
 * the SongSelect chart: the same score always gives the same chart, so two devices agree.
 *
 * (A version number for the generator comes with storing the chart: the plan, slice 1, `docs/DERIVED_CHARTS.md`.)
 */
import type { Score, ScoreMeasure, ScoreNote } from './score.ts'
import { type SheetSection, sheetSections } from './score-structure.ts'

/** A word (or syllable) of a line, with the chords it begins on (`''` for none) */
export interface DerivedWord {
  chord: string
  text: string
}

export interface DerivedSection {
  /** The sheet's name for the section (`''` where it has none) */
  name: string
  /** Which verse this is of the section's lyrics (1-based), or 0 when there is one or none */
  verse: number
  lines: DerivedWord[][]
  /** Whether it has words: a section that has none is its chords, in one line */
  lyrical: boolean
}

const EPS = 1e-6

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
}

/** The part of a measure a section reads: from `from` to before `to` (beats) */
interface Window {
  index: number
  from: number
  to: number
  pickup?: boolean
  /** Where its chords start, if that is before where its words do (a measure that begins with the end of the section before's last word) */
  chordFrom?: number
}

interface Pickup {
  index: number
  at: number
}

const sungNotes = (m: ScoreMeasure): ScoreNote[] =>
  m.voices
    .flat()
    .filter((e): e is ScoreNote => e.kind === 'note' && !e.cue)
    .sort((a, b) => a.start - b.start)

/** The numbers of the ending a measure is under (none if it is under none) */
const endingNumbers = (m: ScoreMeasure): number[] => m.ending?.label.split(',').map(Number) ?? []

/** Whether the measure is in a numbered ending that is not the first (the verses after the first play it) */
function laterEnding(m: ScoreMeasure): boolean {
  const nums = endingNumbers(m)
  return nums.length > 0 && Math.min(...nums) > 1
}

/** Whether a measure is under a numbered ending that is not the last of its group, so the music goes back and does not leave the section there */
function staysInRepeat(measures: ScoreMeasure[], i: number): boolean {
  const nums = endingNumbers(item(measures, i))
  return nums.length > 0 && !nums.includes(topEnding(measures, i))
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
 * Where a pickup into the next section starts in the last measure of one: the first note after a silence of a beat or more (a rest,
 * or time with no note) after which only notes follow, if they have words
 */
function pickupAt(m: ScoreMeasure): number | null {
  const events = m.voices
    .flat()
    .filter(e => !e.cue)
    .sort((a, b) => a.start - b.start)
  const notes = sungNotes(m)
  let end = 0
  for (const n of notes) {
    const after = events.filter(e => e.start >= n.start - EPS)
    const silent = n.start - end >= 1 - EPS
    end = n.start + n.duration
    if (!silent || !after.every(e => e.kind === 'note')) continue
    return after.some(e => e.kind === 'note' && e.syllables.some(x => x.trim())) ? n.start : null
  }
  return null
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
): Pickup | null {
  const first = item(measures, from)
  let open = false
  for (let i = from - 1; i >= before; i--) {
    // (the notes of a pickup into this section are this section's, and their end is not the end of the word before it)
    const last = sungNotes(item(measures, i))
      .filter(e => !(pickup && pickup.index === i && e.start >= pickup.at - EPS))
      .reverse()
      .find(e => e.syllables.some(s => s.trim()))
    if (last) {
      open = last.syllables.some(s => s.trim().endsWith('-'))
      break
    }
  }
  if (!open) return null
  let end = 0
  for (const e of sungNotes(first)) {
    // (a note with a word of its own of the same verse as the one being finished is where the tail stops)
    if (e.syllables.some(s => s.trim()) && !open) break
    open = e.syllables.some(s => s.trim().endsWith('-'))
    end = e.start + e.duration
  }
  return end > 0 ? { index: from, at: end } : null
}

function windowsOf(
  measures: ScoreMeasure[],
  pickupIn: Pickup | null,
  pickupOut: Pickup | null,
  tailIn: Pickup | null,
  tailOut: Pickup | null,
  home: number[],
  section: number
): Window[] {
  const out: Window[] = []
  if (pickupIn) out.push({ index: pickupIn.index, from: pickupIn.at, to: Infinity, pickup: true })
  measures.forEach((_, i) => {
    if (home[i] !== section) return
    out.push({
      index: i,
      from: tailIn && tailIn.index === i ? tailIn.at : 0,
      ...(tailIn && tailIn.index === i ? { chordFrom: 0 } : {}),
      to: pickupOut && pickupOut.index === i ? pickupOut.at : Infinity,
    })
  })
  if (tailOut) out.push({ index: tailOut.index, from: 0, to: tailOut.at })
  return out
}

function tokensOf(
  measures: ScoreMeasure[],
  windows: Window[],
  row: number,
  pass = row + 1
): Token[] {
  const tokens: Token[] = []
  for (const w of windows) {
    if (!w.pickup && !playsIn(measures, w.index, pass)) continue
    const m = item(measures, w.index)
    const notes = sungNotes(m)
    // (a numbered ending with no words of its own for this verse shares the first it has)
    const own = m.ending ? notes.some(e => (e.syllables[row] ?? '').trim()) : true
    for (const e of notes) {
      if (e.start < w.from - EPS || e.start >= w.to - EPS) continue
      const s = (own ? e.syllables[row] : e.syllables.find(x => x.trim())) ?? ''
      if (!s.trim()) continue
      tokens.push({
        measure: w.index,
        bar: w.pickup ? w.index + 1 : w.index,
        at: e.start,
        length: e.duration,
        silence: 0,
        text: s.replace(/-$/, ''),
        join: s.endsWith('-'),
      })
    }
  }
  // (the silence after each word: a rest of a beat or more is the end of a phrase)
  const base: number[] = []
  measures.reduce((total, m, i) => {
    base[i] = total
    return total + m.length
  }, 0)
  tokens.forEach((t, k) => {
    const next = tokens[k + 1]
    if (!next) return
    const here = item(base, t.measure) + t.at
    t.silence = item(base, next.measure) + next.at - (here + t.length)
  })
  // (a sheet that writes a verse as "(2. The Father's ..." closes the bracket on the first word: it is the number's, not the word's)
  const first = tokens[0]
  if (first?.text.includes(')') && !first.text.includes('('))
    first.text = first.text.replace(/\)/g, '')
  return tokens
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
      tokens
        .slice(i, j + 1)
        .map(t => ({ chord: t.chord ?? '', text: t.text + (t.join ? '' : ' ') }))
    )
    j = i - 1
  }
  return lines
}

/**
 * The chart of a lead sheet, section by section. A row of words is read with the ending of its own pass (the second row with the 2nd
 * ending); `lastRowLastPass` reads a box's last row with its last ending instead, where it has more endings than rows: Indescribable's
 * CHORUS 1 & 2 has two rows and three endings, its first row sung the first and second time, its second (Chorus 2) the third.
 */
export function deriveSections(
  score: Score,
  options: { lastRowLastPass?: boolean } = {}
): DerivedSection[] {
  const out: DerivedSection[] = []
  const ms = score.measures
  const secs = sectionsOf(score)
  // the pickup into each section: in the last measure of the one before it
  const pickups = secs.map((s, k): Pickup | null => {
    if (k === 0) return null
    const last = s.from - 1
    // (an ending that is not the last of its brackets goes back to repeat: the lead-in under the last leaves the section)
    if (staysInRepeat(ms, last)) return null
    const at = pickupAt(item(ms, last))
    if (at === null || continuesWord(ms, item(secs, k - 1).from, last, at)) return null
    return { index: last, at }
  })
  // the end of a word that the section before began, in the first measure of each
  const tails = secs.map((sec, k) => {
    const prev = secs[k - 1]
    return prev ? tailAt(ms, sec.from, prev.from, pickups[k] ?? null) : null
  })
  const home = homeOf(ms, secs)
  secs.forEach((sec, k) => {
    const windows = windowsOf(
      ms,
      pickups[k] ?? null,
      pickups[k + 1] ?? null,
      tails[k] ?? null,
      tails[k + 1] ?? null,
      home,
      k
    )
    const rows = Math.max(
      0,
      ...windows.flatMap(w => sungNotes(item(ms, w.index)).map(e => e.syllables.length))
    )
    const verses: number[] = []
    for (let r = 0; r < rows; r++) if (tokensOf(ms, windows, r).length) verses.push(r)
    if (!verses.length) {
      const chords: DerivedWord[] = []
      for (const w of windows)
        for (const c of item(ms, w.index).chords)
          if (c.start >= (w.chordFrom ?? w.from) - EPS && c.start < w.to - EPS)
            chords.push({ chord: c.text, text: '' })
      // (a section that has no words and no chords is nothing: a pickup that was taken by the one it leads into)
      if (chords.length) out.push({ name: sec.name, verse: 0, lines: [chords], lyrical: false })
      return
    }
    // (the highest ending in the box, the last pass, which its last row is read with where asked and it has more endings than rows)
    const top = Math.max(0, ...windows.flatMap(w => endingNumbers(item(ms, w.index))))
    const lastPass = options.lastRowLastPass && top > verses.length ? top : 0
    const lastRow = verses.at(-1)
    for (const r of verses) {
      const pass = lastPass && r === lastRow ? lastPass : r + 1
      const tokens = tokensOf(ms, windows, r, pass)
      for (const w of windows) {
        if (!w.pickup && !playsIn(ms, w.index, pass)) continue
        for (const c of item(ms, w.index).chords) {
          if (c.start < (w.chordFrom ?? w.from) - EPS || c.start >= w.to - EPS) continue
          // (the chord goes on the first word at or after it)
          const at = tokens.find(
            t => t.measure > w.index || (t.measure === w.index && t.at >= c.start - EPS)
          )
          if (at) at.chord = at.chord ? `${at.chord} ${c.text}` : c.text
        }
      }
      out.push({
        name: sec.name,
        verse: verses.length > 1 ? r + 1 : 0,
        lines: linesOf(tokens),
        lyrical: true,
      })
    }
  })
  return out
}

/** The sections as ChordPro text: a `{comment:}` for each, then its lines with the chords in brackets */
export function toChordPro(sections: DerivedSection[]): string {
  return sections
    .map(s => {
      const head = `{comment: ${s.name || 'Section'}${s.verse ? ` ${s.verse}` : ''}}`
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
