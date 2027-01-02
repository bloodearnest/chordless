/**
 * The structure of a song as its lead sheet plays it: `docs/LEAD_SHEETS.md`, "Structure". The sheet
 * writes each section once, with repeat signs, numbered endings and jumps (D.S., D.C., coda, Fine);
 * `playOrder` follows them to give the measures in the order they are played, `playSteps` groups
 * those into the sections they come from, and `matchChart` finds the chart's section for each step
 * by the lyrics (the sheet's names and the chart's rarely agree: "CHORUS 1 & 2" is two chart sections).
 *
 * The conventions followed are the usual ones: a repeat is played twice unless an instruction says
 * ("Play 3 times", "(4x)"), the repeats are not taken again after a D.S. or D.C., and "to Coda" is
 * taken on the way through after a jump.
 */

import { lyricWords } from '../utils/lyric-words.ts'
import { isSungNote, type Score, type ScoreMeasure } from './score.ts'
import { unmarked } from './syllable-marks.ts'

export interface SheetSection {
  name: string
  /** Measure indices into `melody.measures`: from, up to but not including `to` */
  from: number
  to: number
}

/**
 * The sections a sheet is boxed into, in order; measures before the first box are a section of no name. A coda the sheet does not box
 * is a section too, "CODA" (Great Is Your Faithfulness: its bridge is the coda, inside the VERSE 2 box), where it is eight bars or
 * more, or has a line of words that is not what the music it is jumped to from goes on with, or its words to other chords (`codaWords`); a box
 * that starts at it, or within two bars of its sign, is the coda's own.
 */
export function sheetSections(melody: Score): SheetSection[] {
  const ms = melody.measures
  const coda = codaStart(ms)
  const boxed = coda >= 0 && ms.slice(coda, coda + 3).some(m => m.section)
  // (and a coda of fewer than eight bars, a line or two, is an ending of the section it is in, not a section: over the 137
  // sheets of a library, a coda's own section from eight bars bound most with no question)
  const nextBox = ms.findIndex((m, i) => i > coda && m.section)
  const short = coda >= 0 && (nextBox < 0 ? ms.length : nextBox) - coda < CODA_BARS
  const words = coda < 0 ? null : codaWords(melody)
  const isOwn =
    words?.chords === 'other' || (!boxed && (!short || (words?.others ?? 0) >= CODA_WORDS))
  const out: SheetSection[] = []
  ms.forEach((m, i) => {
    const name = m.section ?? (i === coda && isOwn ? 'CODA' : null)
    if (name || i === 0) {
      const last = out[out.length - 1]
      if (last) last.to = i
      out.push({ name: name ?? '', from: i, to: ms.length })
    }
  })
  return out
}

/** The fewest bars an unboxed coda has to be a section of its own */
const CODA_BARS = 8
/** The fewest words of its own that a shorter one has to be */
const CODA_WORDS = 4

const hasDirection = (m: ScoreMeasure | undefined, kind: string) =>
  !!m?.directions.some(d => d.kind === kind)

/**
 * Where the coda is. A sheet that says "to Coda" (its own direction) says where it leaves, and the coda is the first sign after it: a
 * coda is often a sign and its label ("Coda") on the bars that follow, and it starts at the first. A sheet that only has the sign
 * twice (the one to leave at and the one to arrive at) has it in the last. -1 for a sheet with none
 */
function codaStart(ms: ScoreMeasure[]): number {
  const leaveAt = ms.findIndex(m => hasDirection(m, 'to-coda'))
  let codaAt = -1
  if (leaveAt >= 0) codaAt = ms.findIndex((m, i) => i > leaveAt && hasDirection(m, 'coda'))
  if (codaAt < 0)
    ms.forEach((m, i) => {
      if (hasDirection(m, 'coda')) codaAt = i
    })
  return codaAt
}

/** The bars a jump lands on: the coda's first, and the segno's where a D.S. goes to it */
export function landingBars(ms: ScoreMeasure[]): number[] {
  const coda = codaStart(ms)
  const segno = ms.some(m => hasDirection(m, 'da-segno'))
    ? ms.findIndex(m => hasDirection(m, 'segno'))
    : -1
  return [coda, segno].filter(at => at >= 0)
}

/** What a sheet's coda says, against what the music that jumps to it goes on with where the jump is not taken */
export interface CodaWords {
  /** The coda's first bar, and the last bar before the jump to it */
  coda: number
  left: number
  /** Where the words stop that are the same as those after `left` (null: the first is another) */
  said: { bar: number; at: number } | null
  /** How many words it has after those, up to the next box */
  others: number
  /**
   * Whether what it says again has the chords that are there after `left` too (`same`), or it says nothing else and ends another way (`other`: the
   * last time, on the home chord). Null where it says nothing again, or goes on to words of its own with other chords under those before
   */
  chords: 'same' | 'other' | null
}

/**
 * The words of a coda. It mostly says again the end of the line it is jumped to from ("have Your way in me", and in the coda "have Your way in
 * me"), which the section it leaves has. Null where the sheet has no coda, or never jumps to it
 */
export function codaWords(melody: Score): CodaWords | null {
  const ms = melody.measures
  const coda = codaStart(ms)
  if (coda < 0) return null
  const order = playOrder(melody)
  const at = order.findIndex(
    ({ measure }, i) => measure === coda && i > 0 && (order[i - 1] as Played).measure < coda - 1
  )
  const left = order[at - 1]?.measure
  if (left === undefined) return null
  const nextBox = ms.findIndex((m, i) => i > coda && m.section)
  const end = nextBox < 0 ? ms.length : nextBox
  const wordsFrom = (from: number, to: number) =>
    ms.slice(from, to).flatMap((m, i) =>
      m.voices
        .flat()
        .filter(isSungNote)
        .sort((a, b) => a.start - b.start)
        .flatMap(note => {
          const text = note.syllables.find(each => each.trim())?.trim()
          const letters = text?.toLowerCase().replace(/[^\p{L}\p{N}-]/gu, '')
          return text
            ? [{ bar: from + i, start: note.start, at: note.start + note.duration, letters, text }]
            : []
        })
    )
  const words = wordsFrom(coda, end)
  const next = wordsFrom(left + 1, left + 1 + end - coda)
  const other = words.findIndex(({ letters }, i) => letters !== next[i]?.letters)
  let same = other < 0 ? words.length : other
  // (only up to the end of a phrase: the start of a line that then ends another way is that line's. "always faithful I believe", for "always faithful to". But where
  // the jump is in the middle of a word, whose end cannot be left alone, up to the end of any word)
  const isCut = wordsFrom(left, left + 1)
    .at(-1)
    ?.text.endsWith('-')
  const isEnd = (i: number) => {
    const [word, after] = [words[i], words[i + 1]]
    if (!word || !after) return !word?.text.endsWith('-')
    if (isCut || word.text.endsWith('-')) return !word.text.endsWith('-')
    const between = ms.slice(word.bar, after.bar).reduce((sum, { length }) => sum + length, 0)
    return /[.,;:!?]["”’)]*$/.test(word.text) || between + after.start - word.at >= 1
  }
  while (same > 0 && !isEnd(same - 1)) same--
  const last = words[same - 1]
  const others = words.slice(same).filter(({ text }) => !text.endsWith('-')).length
  // (all of it, where it has no words but those)
  const to = others ? last && { bar: last.bar, at: last.at } : { bar: end - 1, at: Infinity }
  const chordsFrom = (from: number, count: number, at: number) =>
    ms.slice(from, from + count).flatMap(({ chords }, i) =>
      chords
        .filter(({ start }) => i < count - 1 || start < at)
        .map(({ text }) => unmarked(text))
        .filter(name => name !== 'N.C.')
    )
  let chords: CodaWords['chords'] = null
  if (to) {
    const count = to.bar - coda + 1
    const there = chordsFrom(left + 1, count, Infinity)
    // (it can end before the other does)
    const isSame = chordsFrom(coda, count, to.at).every((name, i) => name === there[i])
    if (isSame) chords = 'same'
    else if (!others) chords = 'other'
  }
  return { coda, left, said: last ? { bar: last.bar, at: last.at } : null, others, chords }
}

/** Whether the ending's numbers ("1", "2,3") include this pass */
function endingHas(label: string, pass: number): boolean {
  return label.split(',').some(n => Number(n.trim()) === pass)
}

/** How many times the repeat that ends at `end` and starts at `start` is played, from a "Play 3 times" or "(4x)" in it */
function timesOf(measures: ScoreMeasure[], start: number, end: number): number {
  for (let i = start; i <= end; i++)
    for (const d of measures[i]?.directions ?? []) {
      const m = d.kind === 'text' ? /(\d+)\s*(?:x\b|times)/i.exec(d.text) : null
      if (m && !/^\s*\(?\d+(?:st|nd|rd|th)/i.test(d.text)) return Number(m[1])
    }
  return 2
}

/** One measure as played: its index, and the pass of the repeat it is in (1 for the first time through) */
export interface Played {
  measure: number
  pass: number
}

/** The measures in the order they are played, following the repeats, endings and jumps */
export function playOrder(melody: Score): Played[] {
  const ms = melody.measures
  const out: Played[] = []
  const has = hasDirection
  const segnoAt = ms.findIndex(m => has(m, 'segno'))
  const codaAt = codaStart(ms)
  // The last numbered ending of the group of endings each measure is in: the part that is played last, after which the
  // repeat is done, though it has no repeat sign of its own to say so (a second ending ends in a plain or a double bar)
  const lastEnding: number[] = ms.map(() => 0)
  for (let k = 0; k < ms.length; k++) {
    // (a run of bars that have an ending: the first and second ending of one repeat follow one another)
    if (!ms[k]?.ending || ms[k - 1]?.ending) continue
    let end = k
    const numbers = new Set([0])
    while (ms[end]?.ending) {
      for (const n of (ms[end] as ScoreMeasure).ending?.label.split(',') ?? [])
        numbers.add(Number(n))
      end++
    }
    let top = Math.max(...numbers)
    // (a time that no ending is for goes straight on, past them: where there is one and the last ending goes back, there is another
    // after it. O Come All You Unfaithful's verses are sung four times, with one ending, for 1 and 3)
    if (ms[end - 1]?.barline === 'repeat-end' && numbers.size <= top) top++
    for (let j = k; j < end; j++) lastEnding[j] = top
  }
  /** Where the repeat that `start` begins is closed: its repeat sign, or the last bar of the endings after it (-1: none) */
  const closeOf = (start: number) => {
    let j = start
    while (j < ms.length && ms[j]?.barline !== 'repeat-end') {
      if (j > start && ms[j]?.repeatStart) return -1
      j++
    }
    if (j >= ms.length) return -1
    // (the endings after the repeat sign, one after another)
    if (ms[j]?.ending) while (ms[j + 1]?.ending && !ms[j + 1]?.repeatStart) j++
    return j
  }
  /**
   * How many times a repeat is played: as it says, or as its endings are numbered; after the jump to the coda, as a "4th time to
   * Coda" in it counts (the times through the song: Behold Him's chorus is played twice, and after the D.S. twice more)
   */
  const totalOf = (start: number, end: number) =>
    Math.max(
      timesOf(ms, start, end),
      lastEnding[end] as number,
      ...(jumped === 'coda'
        ? ms
            .slice(start, end + 1)
            .flatMap(m => m.directions.map(d => (d.kind === 'to-coda' ? (d.time ?? 0) : 0)))
        : [])
    )
  let i = 0
  let pass = 1
  let start = 0
  // (the times each repeat has been played, by where it starts: the endings of one may count on past a jump, as Way Maker's do:
  // its chorus is played four times before the D.S., by endings 1, 2, 3 and 4, and twice after it, by 5 and 6)
  const done = ms.map(() => 0)
  // (a repeat played to its end before a jump is played once after it, by its last ending)
  let through = false
  const visits = ms.map(() => 0)
  let jumped: 'coda' | 'fine' | 'plain' | null = null
  // (each D.S. or D.C. is taken once, and a later one too: Indescribable's 2nd ending ends in a D.S., its 3rd in a D.S. al Coda;
  // none after the coda is taken)
  const taken = new Set<number>()
  let coda = false
  let back = false
  // (the bar a jump lands on is played, if it is in an ending: No Other Name's D.S. lands on its verse's 2nd-ending bar)
  let landed = false
  // (the times a run of endings with no repeat sign has been come to, by its first bar: they count the times round a D.C., as
  // One Thing Remains' chorus's 1st ending is its D.C. and its 2nd and 3rd go on)
  const reached = new Map<number, number>()
  /** Land on a bar by a jump: in the repeat it is in, the next of that repeat's times (See His Love's D.S. lands in its verse) */
  const land = (to: number) => {
    let from = to
    while (from > 0 && !ms[from]?.repeatStart) from--
    const close = closeOf(from)
    if (from < to && close >= to) {
      const before = done[from] as number
      start = from
      through = before >= totalOf(from, close)
      pass = through ? 1 : before + 1
    } else {
      start = to
      through = false
      pass = 1
    }
    landed = true
  }
  for (let steps = 0; i < ms.length && steps < 5000; steps++) {
    const m = ms[i] as ScoreMeasure
    // A repeat come to from before it: its first time, or the next of its times after a jump
    if ((m.repeatStart || i === 0) && !back) {
      const close = closeOf(i)
      if (close >= 0) {
        const before = done[i] as number
        start = i
        through = before >= totalOf(i, close)
        pass = through ? 1 : before + 1
      }
    }
    back = false
    // An ending that is not for this pass is skipped; played through, only the last one is
    let group = i
    while (ms[group - 1]?.ending) group--
    const close = closeOf(start)
    const inRepeat = start <= i && close >= i
    if (m.ending && !inRepeat && group === i) reached.set(i, (reached.get(i) ?? 0) + 1)
    if (landed) landed = false
    else if (m.ending?.start || (m.ending && out.length === 0)) {
      let last = 0
      for (let j = i; ms[j]?.ending; j++)
        last = Math.max(last, ...(ms[j]?.ending?.label.split(',').map(Number) ?? [0]))
      const mine = through
        ? (m.ending.label.split(',').map(Number) as number[]).includes(last)
        : endingHas(m.ending.label, inRepeat ? pass : (reached.get(group) ?? 1))
      if (!mine) {
        let j = i
        while (ms[j]?.ending && (j === i || !ms[j]?.ending?.start)) j++
        i = j
        continue
      }
    }
    out.push({ measure: i, pass: through ? 1 : pass })
    if (!through && start <= i) done[start] = Math.max(done[start] as number, pass)
    visits[i] = (visits[i] as number) + 1

    const dirs = m.directions
    // ("4th time to Coda": the fourth time the bar is played)
    const toCoda =
      dirs.some(d => d.kind === 'to-coda' && (d.time === null || d.time === visits[i])) ||
      (has(m, 'coda') && i !== codaAt)
    if (jumped === 'coda' && toCoda && codaAt > i) {
      i = codaAt
      jumped = 'plain'
      coda = true
      land(i)
      continue
    }
    if (jumped === 'fine' && has(m, 'fine')) break
    if (!coda && !taken.has(i)) {
      const jump = dirs.find(d => d.kind === 'da-segno' || d.kind === 'da-capo')
      if (jump) {
        taken.add(i)
        jumped = jump.al ?? 'plain'
        i = jump.kind === 'da-segno' && segnoAt >= 0 ? segnoAt : 0
        land(i)
        continue
      }
    }
    if (!through && m.barline === 'repeat-end' && close >= 0 && pass < totalOf(start, close)) {
      pass++
      i = start
      back = true
      continue
    }
    // The repeat is over: what follows is played once, until the next
    if (close === i) {
      through = false
      pass = 1
      start = i + 1
    }
    i++
  }
  return out
}

/**
 * One go at a section: the runs of measures played in it (an ending that is skipped leaves a gap),
 * in the pass of the repeat it was played in.
 */
export interface PlayStep {
  /** Index into `sheetSections` */
  section: number
  /** The first measure played, and the one after the last */
  from: number
  to: number
  /** The runs of measure indices played: `[from, to)` each, in order */
  spans: [number, number][]
  /** The pass of the repeat it was played in: 1 for the first time, 2 for the second */
  pass: number
}

/**
 * The section each measure is played in: the box it is in, but where a box starts within an ending, the ending after it starts with the
 * end of the section before that box, for as many bars as the first did (All Hail King Jesus: the 1st ending of its CHORUS 1a is the
 * chorus's last bar and then the TURNAROUND, and the 2nd is the chorus's last bar only)
 */
function homesOf(ms: ScoreMeasure[], sections: SheetSection[]): number[] {
  const homes = sections.flatMap(({ from, to }, at) => Array.from({ length: to - from }, () => at))
  // (the bar the ending a measure is in starts at; and, of the last ending a box starts within, its section and its bars before the box)
  let start = 0
  let cut = { home: 0, bars: 0 }
  ms.forEach((m, i) => {
    if (!m.ending) cut = { home: 0, bars: 0 }
    else if (m.ending.start) start = i
    if (m.ending && m.section) cut = { home: homes[start] as number, bars: i - start }
    else if (m.ending && i - start < cut.bars) homes[i] = cut.home
  })
  return homes
}

export function playSteps(melody: Score, order = playOrder(melody)): PlayStep[] {
  const sections = sheetSections(melody)
  const homes = homesOf(melody.measures, sections)
  const steps: PlayStep[] = []
  let prev = -2
  for (const { measure, pass } of order) {
    const section = homes[measure] as number
    const last = steps[steps.length - 1]
    // (the same section in the same pass is one go, even with an ending skipped in the middle)
    if (last && last.section === section && last.pass === pass && measure > prev) {
      const span = last.spans[last.spans.length - 1] as [number, number]
      if (span[1] === measure) span[1]++
      else last.spans.push([measure, measure + 1])
      last.to = measure + 1
    } else
      steps.push({ section, from: measure, to: measure + 1, spans: [[measure, measure + 1]], pass })
    prev = measure
  }
  return steps
}

/**
 * The times the sheet plays a box, each the runs of bars played: a time starts where the sheet comes to the box from another, or a
 * repeat takes it round again
 */
export function goesThrough(steps: PlayStep[], box: number): [number, number][][] {
  const goes: [number, number][][] = []
  let last: PlayStep | null = null
  for (const step of steps) {
    if (step.section === box) {
      if (last?.section !== box || step.pass > last.pass) goes.push([])
      goes[goes.length - 1]?.push(...step.spans.map(([a, b]): [number, number] => [a, b]))
    }
    last = step
  }
  return goes
}

/** The bars of a box the sheet plays in each pass of its repeat (from 1), in the times it plays the box from its start */
export function barsByPass(steps: PlayStep[], box: number, from: number): Map<number, Set<number>> {
  const passes = new Map<number, Set<number>>()
  let pass = 0
  let last: PlayStep | null = null
  for (const step of steps) {
    if (step.section !== box) pass = 0
    // (once the repeat is over its passes are counted from 1 again, but the bars after it are the same time through)
    else if (step.from === from) pass = step.pass
    else if (last?.to !== step.from) pass = 0
    if (pass) {
      const bars = passes.get(pass) ?? new Set()
      for (const [a, b] of step.spans) for (let bar = a; bar < b; bar++) bars.add(bar)
      passes.set(pass, bars)
    }
    last = step
  }
  return passes
}

/**
 * The lyric words of a run of measures, for a verse (0 is the first). A verse the run has no words
 * for (the chorus a second time, written once) is read from the first.
 */
export function stepWords(melody: Score, step: PlayStep, verse = step.pass - 1): string[] {
  const read = (v: number) => {
    let text = ''
    for (const [from, to] of step.spans)
      for (const m of melody.measures.slice(from, to))
        for (const e of m.voices.flat().sort((a, b) => a.start - b.start)) {
          const syl = isSungNote(e) ? e.syllables[v] : ''
          if (syl) text += syl.endsWith('-') ? syl.slice(0, -1) : `${syl} `
        }
    return lyricWords(text)
  }
  const mine = read(verse)
  return mine.length || verse === 0 ? mine : read(0)
}

/** A section of the chart: its label and the lyrics in it */
export interface ChartText {
  label: string
  text: string
}

/**
 * How alike two lyrics are, 0 to 1: the Dice coefficient of their word pairs, or of their words
 * (counted for less) where the words are the same but the order is not, as when a section is
 * sung from a different place.
 */
export function lyricSimilarity(a: string[], b: string[]): number {
  const dice = (x: Set<string>, y: Set<string>) => {
    if (!x.size || !y.size) return 0
    let both = 0
    for (const g of x) if (y.has(g)) both++
    return (2 * both) / (x.size + y.size)
  }
  const pairs = (w: string[]) => new Set(w.slice(1).map((x, i) => `${w[i]} ${x}`))
  const single = dice(new Set(a), new Set(b))
  return a.length < 2 || b.length < 2 ? single : Math.max(dice(pairs(a), pairs(b)), single * 0.85)
}

/** How many verses of lyrics are written under a run of measures (strophic songs print all of them under one section) */
export function verseRows(melody: Score, step: PlayStep): number {
  let rows = 0
  for (const [from, to] of step.spans)
    for (const m of melody.measures.slice(from, to))
      for (const voice of m.voices)
        for (const e of voice)
          if (isSungNote(e))
            e.syllables.forEach((s, i) => {
              if (s) rows = Math.max(rows, i + 1)
            })
  return rows
}

/** Whether a row has words of its own in these bars (`stepWords` gives a row with none the first row's) */
export const sings = (
  melody: Score,
  { from, to }: Pick<SheetSection, 'from' | 'to'>,
  row: number
): boolean =>
  melody.measures
    .slice(from, to)
    .some(measure =>
      measure.voices.some(voice =>
        voice.some(event => event.kind === 'note' && event.syllables[row])
      )
    )

/** Whether a row of a box is other words for the rows above it, marked by a footnote's "*" (How Great Thou Art's fifth row) */
export const isAlternateRow = (melody: Score, box: SheetSection, row: number) =>
  melody.measures
    .slice(box.from, box.to)
    .some(measure =>
      measure.voices.some(voice =>
        voice.some(event => event.kind === 'note' && (event.syllables[row] ?? '').startsWith('*'))
      )
    )

/** Whether a row of a box has words in its last bar only: the pickup into the next box's row of that number (Way Maker's first CHORUS) */
export const isPickupRow = (melody: Score, { from, to }: SheetSection, row: number) =>
  to - from > 1 &&
  !sings(melody, { from, to: to - 1 }, row) &&
  sings(melody, { from: to - 1, to }, row)

/** The chart sections the lyrics of every verse of a step say, best match first for each verse; null where none is near */
export function matchVerses(melody: Score, step: PlayStep, chart: ChartText[]): (string | null)[] {
  const chartWords = chart.map(c => lyricWords(c.text))
  return Array.from({ length: Math.max(1, verseRows(melody, step)) }, (_, v) => {
    const mine = stepWords(melody, step, v)
    const scores = chartWords.map(w => lyricSimilarity(mine, w))
    const best = Math.max(0, ...scores)
    return mine.length >= 3 && best >= 0.3 ? (chart[scores.indexOf(best)] as ChartText).label : null
  })
}

export interface Matched {
  step: PlayStep
  /** The chart section it is, or null where the lyrics do not say */
  label: string | null
  score: number
}

/**
 * The chart section of each step, by the lyrics: the sheet's words (the verse of the pass) against
 * each chart section's. Identical sections (Chorus 1, Chorus 2) go to the first one not used yet.
 * A step with no words (an instrumental) goes by the name of its sheet section.
 */
export function matchChart(melody: Score, steps: PlayStep[], chart: ChartText[]): Matched[] {
  const sections = sheetSections(melody)
  const chartWords = chart.map(c => lyricWords(c.text))
  const used = new Set<number>()
  return steps.map(step => {
    const mine = stepWords(melody, step)
    if (mine.length < 3) {
      const name = (sections[step.section]?.name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
      const byName = chart.findIndex(
        c => name && c.label.toLowerCase().replace(/[^a-z0-9]/g, '') === name
      )
      return { step, label: byName >= 0 ? (chart[byName] as ChartText).label : null, score: 0 }
    }
    const scores = chartWords.map(w => lyricSimilarity(mine, w))
    const best = Math.max(0, ...scores)
    if (best < 0.3) return { step, label: null, score: best }
    const tied = scores.flatMap((s, i) => (s >= best - 0.15 ? [i] : []))
    // (the earliest of the near matches not used yet: a chart repeats a chorus's words in its ending)
    const pick = tied.find(i => !used.has(i)) ?? (scores.indexOf(best) as number)
    used.add(pick)
    return { step, label: (chart[pick] as ChartText).label, score: best }
  })
}
