/**
 * The ChordPro made from a lead sheet (`derive-chordpro.ts`) takes its layout from the song's SongSelect ChordPro, where there is one
 * (`docs/DERIVED_CHARTS.md`, "The generator"). The words, chords and bars stay the sheet's; what is taken from the ChordPro is what
 * the sheet does not say: where a line ends, how a word is spelt, a word the sheet prints in two pieces. Over
 * 137 songs this lifts the lines reproduced exactly from 53% to about 85%.
 *
 * Nothing here reads or writes stored data, and the same inputs always give the same text.
 */
import type { DerivedSection, DerivedWord } from './derive-chordpro.ts'
import { ChordProParser } from './parser.ts'

/** A word as the generator wrote it: its pieces (syllables), each with the chord on it */
interface Word {
  pieces: DerivedWord[]
  /** Its letters only */
  raw: string
}

/** A word of the ChordPro */
interface ChartWord {
  surface: string
  key: string
}

interface ChartSection {
  label: string
  lines: ChartWord[][]
}

/** What the ChordPro says about how words are spelt, where lines end, and what its sections are called */
export interface ChartIndex {
  sections: ChartSection[]
  /** A word's key, and how the ChordPro spells it */
  vocabulary: Map<string, string>
  /** Pairs of words with a line end between them, and pairs inside a line */
  lineEnds: Set<string>
  insideLines: Set<string>
}

const lettersOf = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')

/** What a sheet leaves out of a word and a chart does not ("ev'ry" is "every"): both are read as the full word */
const unelide = (letters: string) =>
  letters
    .replace(/^evr/, 'ever')
    .replace(/^heavn/, 'heaven')
    .replace(/^nevr/, 'never')
    .replace(/^ovr/, 'over')

const keyOf = (text: string) => unelide(lettersOf(text))

/** The two-word keys of a run of words */
const pairsOf = (keys: string[]) => keys.slice(1).map((key, i) => `${keys[i]} ${key}`)

/** What a ChordPro's words, lines and sections are, to take a layout from */
export function indexChart(chordpro: string): ChartIndex {
  const sections: ChartSection[] = []
  for (const section of new ChordProParser().parse(chordpro).sections) {
    const lines: ChartWord[][] = []
    for (const line of section.lines) {
      const text = line.segments.map(s => s.lyrics).join('')
      if (/alt(ernate|\.)?\s*lyrics/i.test(text)) continue
      const words = text
        .replace(/\s-\s/g, '')
        .split(/\s+/)
        .filter(w => lettersOf(w))
        .map(surface => ({ surface, key: keyOf(surface) }))
      if (words.length) lines.push(words)
    }
    sections.push({ label: section.label ?? '', lines })
  }
  const vocabulary = new Map<string, string>()
  const lineEnds = new Set<string>()
  const insideLines = new Set<string>()
  for (const section of sections)
    section.lines.forEach((line, n) => {
      for (const word of line) if (!vocabulary.has(word.key)) vocabulary.set(word.key, word.surface)
      for (const pair of pairsOf(line.map(w => w.key))) insideLines.add(pair)
      const next = section.lines[n + 1]
      const last = line[line.length - 1]
      const first = next?.[0]
      if (last && first) lineEnds.add(`${last.key} ${first.key}`)
    })
  return { sections, vocabulary, lineEnds, insideLines }
}

/** The words of a section as the generator wrote it, and after which of them it ended a line */
function wordsOf(section: DerivedSection): { words: Word[]; ends: boolean[] } {
  const words: Word[] = []
  const ends: boolean[] = []
  for (const line of section.lines) {
    let pieces: DerivedWord[] = []
    const finish = () => {
      words.push({ pieces, raw: lettersOf(pieces.map(p => p.text).join('')) })
      ends.push(false)
      pieces = []
    }
    for (const piece of line) {
      pieces.push({ ...piece })
      if (/\s$/.test(piece.text)) finish()
    }
    if (pieces.length) finish()
    ends[ends.length - 1] = true
  }
  return { words, ends }
}

/** A word the sheet prints in two pieces ("faith ful") is one, when the ChordPro has it so and has neither piece */
function joinSplitWords(words: Word[], ends: boolean[], chart: ChartIndex) {
  const out: Word[] = []
  const outEnds: boolean[] = []
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as Word
    const next = words[i + 1]
    if (
      next &&
      !ends[i] &&
      !chart.vocabulary.has(unelide(word.raw)) &&
      !chart.vocabulary.has(unelide(next.raw)) &&
      chart.vocabulary.has(unelide(word.raw + next.raw))
    ) {
      const last = word.pieces[word.pieces.length - 1] as DerivedWord
      last.text = last.text.trimEnd()
      out.push({ pieces: [...word.pieces, ...next.pieces], raw: word.raw + next.raw })
      outEnds.push(ends[i + 1] as boolean)
      i++
    } else {
      out.push(word)
      outEnds.push(ends[i] as boolean)
    }
  }
  return { words: out, ends: outEnds }
}

/** The punctuation a word ends with */
// (the pattern can match nothing, so it always matches)
const punctuationOf = (text: string) => (/[^\w\s']*$/.exec(text.trim()) as RegExpExecArray)[0]

/** Take a word's spelling from the ChordPro, keeping the sheet's punctuation */
function respell(word: Word, surface: string) {
  const first = word.pieces[0] as DerivedWord
  const punctuation = punctuationOf(word.pieces.map(p => p.text).join(''))
  first.text = `${surface.replace(/[^\w']+$/, '')}${punctuation} `
  for (const piece of word.pieces.slice(1)) piece.text = ''
  word.raw = lettersOf(surface)
}

/** A word the sheet spells as the ChordPro spells it with an elision ("ev'ry"): one piece, spelt the ChordPro's way */
function spellAsChart(words: Word[], chart: ChartIndex) {
  for (const word of words) {
    const surface = chart.vocabulary.get(unelide(word.raw))
    if (word.pieces.length === 1 && surface && lettersOf(surface) !== word.raw)
      respell(word, surface)
  }
}

/** How many single-letter changes turn one word into another */
function distance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [
    i,
    ...new Array<number>(b.length).fill(0),
  ])
  for (let j = 1; j <= b.length; j++) (rows[0] as number[])[j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      (rows[i] as number[])[j] = Math.min(
        ((rows[i - 1] as number[])[j] as number) + 1,
        ((rows[i] as number[])[j - 1] as number) + 1,
        ((rows[i - 1] as number[])[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
  return (rows[a.length] as number[])[b.length] as number
}

/** The section of the ChordPro the words are of: the one with most of their word pairs, and how large a share that is */
function sectionOf(
  keys: string[],
  chart: ChartIndex
): { section: ChartSection | null; share: number } {
  const mine = new Set(pairsOf(keys))
  let best: ChartSection | null = null
  let share = 0
  for (const section of chart.sections) {
    const theirs = new Set(section.lines.flatMap(line => pairsOf(line.map(w => w.key))))
    let shared = 0
    for (const pair of mine) if (theirs.has(pair)) shared++
    const score = shared / Math.max(1, mine.size)
    if (score > share) {
      share = score
      best = section
    }
  }
  return { section: best, share }
}

/** Pairs of the words of a section and the ChordPro's, found by the longest common subsequence of their keys */
function alignWords(mine: string[], theirs: string[]): [number, number][] {
  const table = Array.from({ length: mine.length + 1 }, () => new Uint16Array(theirs.length + 1))
  const at = (i: number, j: number) => (table[i] as Uint16Array)[j] as number
  for (let i = mine.length - 1; i >= 0; i--)
    for (let j = theirs.length - 1; j >= 0; j--)
      (table[i] as Uint16Array)[j] =
        mine[i] === theirs[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
  const pairs: [number, number][] = []
  let i = 0
  let j = 0
  while (i < mine.length && j < theirs.length) {
    if (mine[i] === theirs[j]) {
      pairs.push([i, j])
      i++
      j++
    } else if (at(i + 1, j) >= at(i, j + 1)) i++
    else j++
  }
  return pairs
}

/** Between two words that line up, the same number of words on each side that differ by a letter or two: the ChordPro's spelling is taken */
function takeNearMisses(
  words: Word[],
  anchors: [number, number][],
  surfaces: string[],
  keys: string[]
) {
  const bounds: [number, number][] = [[-1, -1], ...anchors, [words.length, keys.length]]
  for (let k = 0; k + 1 < bounds.length; k++) {
    const [fromMine, fromTheirs] = bounds[k] as [number, number]
    const [toMine, toTheirs] = bounds[k + 1] as [number, number]
    const count = toMine - fromMine - 1
    if (count <= 0 || count !== toTheirs - fromTheirs - 1) continue
    for (let n = 0; n < count; n++) {
      const word = words[fromMine + 1 + n] as Word
      const theirs = keys[fromTheirs + 1 + n] as string
      const mine = unelide(word.raw)
      if (
        mine.length >= 3 &&
        distance(mine, theirs) <= 2 &&
        Math.abs(mine.length - theirs.length) <= 2
      )
        respell(word, surfaces[fromTheirs + 1 + n] as string)
    }
  }
}

/** Where the ChordPro ends a line, for each of the words that line up with its words: `true` after the last word of a line */
function lineEndsOf(section: ChartSection | null): {
  keys: string[]
  surfaces: string[]
  ends: boolean[]
} {
  const keys: string[] = []
  const surfaces: string[] = []
  const ends: boolean[] = []
  for (const line of section?.lines ?? [])
    line.forEach((word, n) => {
      keys.push(word.key)
      surfaces.push(word.surface)
      ends.push(n === line.length - 1)
    })
  return { keys, surfaces, ends }
}

/** A section with the ChordPro's layout, and what the ChordPro calls the section with its words (null: they are none of its) */
export interface LaidOutSection extends DerivedSection {
  chartLabel?: string | null
}

/** One section, with the ChordPro's layout */
function reconcileSection(section: DerivedSection, chart: ChartIndex): LaidOutSection {
  const written = wordsOf(section)
  const { words, ends: generatorEnds } = joinSplitWords(written.words, written.ends, chart)
  spellAsChart(words, chart)
  const { section: match, share } = sectionOf(
    words.map(w => unelide(w.raw)),
    chart
  )
  const matched = share >= 0.5 ? match : null
  const theirs = lineEndsOf(matched)
  const anchors = alignWords(
    words.map(w => unelide(w.raw)),
    theirs.keys
  )
  takeNearMisses(words, anchors, theirs.surfaces, theirs.keys)
  const carried = new Map(anchors.map(([mine, their]) => [mine, theirs.ends[their] as boolean]))
  const lines: DerivedWord[][] = []
  let line: DerivedWord[] = []
  words.forEach((word, i) => {
    line.push(...word.pieces)
    const next = words[i + 1]
    let end = generatorEnds[i] as boolean
    if (next) {
      const pair = `${unelide(word.raw)} ${unelide(next.raw)}`
      const atEnd = chart.lineEnds.has(pair)
      const inside = chart.insideLines.has(pair)
      if (atEnd && !inside) end = true
      else if (inside && !atEnd) end = false
      else end = carried.get(i) ?? end
    }
    if (end || !next) {
      lines.push(line)
      line = []
    }
  })
  return {
    ...section,
    lines,
    chartLabel: matched ? matched.label : null,
  }
}

/**
 * The generated sections with the layout of the song's SongSelect ChordPro: where its lines end, how its words are spelt, and the
 * words the sheet prints in two pieces. Their names stay the sheet's. A section with no match in the ChordPro is left as it was made.
 */
export function reconcileChordPro(sections: DerivedSection[], chordpro: string): LaidOutSection[] {
  const chart = indexChart(chordpro)
  return sections.map(section => (section.lyrical ? reconcileSection(section, chart) : section))
}
