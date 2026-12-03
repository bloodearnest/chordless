/**
 * A chart made from a lead sheet alone (`docs/DERIVED_CHARTS.md`): the sheet's sections, each verse of
 * each as lines of words with the chords over the words they fall on. Nothing here reads stored data or
 * the SongSelect chart: the same score always gives the same chart, so two devices agree.
 *
 * (A version number for the generator comes with storing the chart: build step 3, `docs/DERIVED_CHARTS.md`.)
 */
import type { Score, ScoreMeasure } from './score.ts'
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

/** The item at an index that is known to be there (the lint rule forbids `!`; an index out of range is a bug here) */
function item<T>(items: ArrayLike<T>, i: number): T {
  return items[i] as T
}

/** A word to be put on a line: where the sheet has it */
interface Token {
  measure: number
  at: number
  text: string
  /** The syllable carries on into the next (a hyphen on the sheet) */
  join: boolean
  chord?: string
}

/** The part of a measure a section reads: from `from` to before `to` (beats) */
interface Window {
  index: number
  from: number
  to: number
  pickup?: boolean
}

interface Pickup {
  index: number
  at: number
}

const sungNotes = (m: ScoreMeasure) =>
  m.voices
    .flat()
    .filter(e => e.kind === 'note' && !e.cue)
    .sort((a, b) => a.start - b.start)

const endingNumbers = (m: ScoreMeasure) => m.ending?.label.split(',').map(Number)

/** Whether the measure is in a numbered ending that is not the first (the verses after the first play it) */
function laterEnding(m: ScoreMeasure): boolean {
  const nums = endingNumbers(m)
  return !!nums && Math.min(...nums) > 1
}

/** The highest ending number of the bracket group a measure is in */
function topEnding(measures: ScoreMeasure[], i: number): number {
  let top = 0
  for (let k = i; measures[k]?.ending; k++)
    top = Math.max(top, ...(endingNumbers(item(measures, k)) ?? []))
  for (let k = i - 1; measures[k]?.ending; k--)
    top = Math.max(top, ...(endingNumbers(item(measures, k)) ?? []))
  return top
}

/** Whether the pass of a repeat (`row`, from 0) plays this measure: a numbered ending is for its own passes, the last for the rest */
function playsIn(measures: ScoreMeasure[], i: number, row: number): boolean {
  const nums = endingNumbers(item(measures, i))
  if (!nums) return true
  const pass = row + 1
  if (nums.includes(pass)) return true
  const top = topEnding(measures, i)
  return pass > top && nums.includes(top)
}

/** Where a pickup into the next section starts in the last measure of one: the notes after a rest of a beat or more, if they have words */
function pickupAt(m: ScoreMeasure): number | null {
  const events = m.voices
    .flat()
    .filter(e => !e.cue)
    .sort((a, b) => a.start - b.start)
  for (let k = 0; k < events.length - 1; k++) {
    const e = item(events, k)
    if (e.kind !== 'rest' || e.duration < 1 - EPS) continue
    if (!events.slice(k + 1).every(o => o.kind === 'note')) continue
    const at = e.start + e.duration
    const sung = events.some(
      o => o.kind === 'note' && o.start >= at - EPS && o.syllables.some(s => s.trim())
    )
    return sung ? at : null
  }
  return null
}

function windowsOf(
  measures: ScoreMeasure[],
  pickupIn: Pickup | null,
  pickupOut: Pickup | null,
  home: number[],
  section: number
): Window[] {
  const out: Window[] = []
  if (pickupIn) out.push({ index: pickupIn.index, from: pickupIn.at, to: Infinity, pickup: true })
  measures.forEach((_, i) => {
    if (home[i] !== section) return
    out.push({
      index: i,
      from: 0,
      to: pickupOut && pickupOut.index === i ? pickupOut.at : Infinity,
    })
  })
  return out
}

function tokensOf(measures: ScoreMeasure[], windows: Window[], row: number): Token[] {
  const tokens: Token[] = []
  for (const w of windows) {
    if (!w.pickup && !playsIn(measures, w.index, row)) continue
    const m = item(measures, w.index)
    const notes = sungNotes(m)
    // (a numbered ending with no words of its own for this verse shares the first it has)
    const own = m.ending
      ? notes.some(e => e.kind === 'note' && (e.syllables[row] ?? '').trim())
      : true
    for (const e of notes) {
      if (e.kind !== 'note' || e.start < w.from - EPS || e.start >= w.to - EPS) continue
      const s = (own ? e.syllables[row] : e.syllables.find(x => x.trim())) ?? ''
      if (!s.trim()) continue
      tokens.push({
        measure: w.index,
        at: e.start,
        text: s.replace(/-$/, ''),
        join: s.endsWith('-'),
      })
    }
  }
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

/** Where a line ends: after a sentence's end once it has four words, or after a comma once it has six */
function breaksAfter(text: string, words: number): boolean {
  if (words < 4 || !/[.?!;:,]$/.test(text)) return false
  return /[.?!;:]$/.test(text) || words >= 6
}

function linesOf(tokens: Token[]): DerivedWord[][] {
  const lines: DerivedWord[][] = []
  let line: DerivedWord[] = []
  let words = 0
  tokens.forEach((t, k) => {
    line.push({ chord: t.chord ?? '', text: t.text + (t.join ? '' : ' ') })
    if (!t.join) words++
    if (!t.join && breaksAfter(t.text, words)) {
      lines.push(line)
      line = []
      words = 0
    }
    if (k === tokens.length - 1 && line.length) lines.push(line)
  })
  return lines
}

/** The chart of a lead sheet, section by section */
export function deriveSections(score: Score): DerivedSection[] {
  const out: DerivedSection[] = []
  const ms = score.measures
  const secs = sectionsOf(score)
  // the pickup into each section: in the last measure of the one before it
  const pickups = secs.map((s, k): Pickup | null => {
    const prev = secs[k - 1]
    if (!prev) return null
    const last = s.from - 1
    if (last < prev.from || laterEnding(item(ms, last))) return null
    const at = pickupAt(item(ms, last))
    return at === null ? null : { index: last, at }
  })
  const home = homeOf(ms, secs)
  secs.forEach((sec, k) => {
    const windows = windowsOf(ms, pickups[k] ?? null, pickups[k + 1] ?? null, home, k)
    const rows = Math.max(
      0,
      ...windows.flatMap(w =>
        sungNotes(item(ms, w.index)).map(e => (e.kind === 'note' ? e.syllables.length : 0))
      )
    )
    const verses: number[] = []
    for (let r = 0; r < rows; r++) if (tokensOf(ms, windows, r).length) verses.push(r)
    if (!verses.length) {
      const chords: DerivedWord[] = []
      for (const w of windows)
        for (const c of item(ms, w.index).chords)
          if (c.start >= w.from - EPS && c.start < w.to - EPS)
            chords.push({ chord: c.text, text: '' })
      out.push({ name: sec.name, verse: 0, lines: [chords], lyrical: false })
      return
    }
    for (const r of verses) {
      const tokens = tokensOf(ms, windows, r)
      for (const w of windows) {
        if (!w.pickup && !playsIn(ms, w.index, r)) continue
        for (const c of item(ms, w.index).chords) {
          if (c.start < w.from - EPS || c.start >= w.to - EPS) continue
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
