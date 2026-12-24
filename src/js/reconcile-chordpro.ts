/**
 * The ChordPro made from a lead sheet (`derive-chordpro.ts`) takes its layout from the song's SongSelect ChordPro, where there is one
 * (`docs/DERIVED_CHARTS.md`, "The generator"). The words, chords and bars stay the sheet's; what is taken from the ChordPro is what
 * the sheet does not say: where a line ends, how a word is spelt and which have capitals, a word the sheet prints in two pieces, and
 * which section the words sung into it from the end of another belong to. Over
 * 137 songs this lifts the lines reproduced exactly from 54% to about 89%.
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
        // (a chord whose bracket is not closed is part of the word after it: no spelling to take)
        .filter(w => lettersOf(w) && !w.includes('['))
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

/** Whether the ChordPro sings one word straight after another, in a line or over its end */
const follows = (chart: ChartIndex, a: string, b: string) =>
  chart.insideLines.has(`${a} ${b}`) || chart.lineEnds.has(`${a} ${b}`)

/** A word the sheet prints in two pieces ("king dom") is one, when the ChordPro has it so and never has the two side by side */
function joinSplitWords(words: Word[], ends: boolean[], chart: ChartIndex) {
  const out: Word[] = []
  const outEnds: boolean[] = []
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as Word
    const next = words[i + 1]
    if (
      next &&
      !ends[i] &&
      !follows(chart, unelide(word.raw), unelide(next.raw)) &&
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

/**
 * The section of the ChordPro the words are of: the one with most of their word pairs, and how large a share that is. Of two with as many
 * (an ending that sings the last line of the chorus), it is the one with the fewest others.
 */
function sectionOf(
  keys: string[],
  chart: ChartIndex
): { section: ChartSection | null; share: number } {
  const mine = new Set(pairsOf(keys))
  let best: ChartSection | null = null
  let share = 0
  let size = 0
  for (const section of chart.sections) {
    const theirs = new Set(section.lines.flatMap(line => pairsOf(line.map(w => w.key))))
    let shared = 0
    for (const pair of mine) if (theirs.has(pair)) shared++
    const score = shared / Math.max(1, mine.size)
    if (score > share || (best && score === share && theirs.size < size)) {
      share = score
      size = theirs.size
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

/** The words of a section, after which of them the generator ended a line, and the section of the ChordPro they are */
interface ReadSection {
  words: Word[]
  ends: boolean[]
  matched: ChartSection | null
  /** The chords of the words it ended with that are another section's (`placeOpenings`): they are played with no words */
  played: string[]
}

/** Read a section's words, spelt and joined as the ChordPro has them */
function readSection(section: DerivedSection, chart: ChartIndex): ReadSection {
  const written = wordsOf(section)
  const { words, ends } = joinSplitWords(written.words, written.ends, chart)
  spellAsChart(words, chart)
  const { section: match, share } = sectionOf(
    words.map(w => unelide(w.raw)),
    chart
  )
  return { words, ends, matched: share >= 0.5 ? match : null, played: [] }
}

const chordsOn = (words: Word[]) =>
  words.flatMap(word => word.pieces.flatMap(piece => piece.chord.split(' ').filter(chord => chord)))

/** Whether words with a chord on them are a line of their own, and not on their way into another: more than the first has one, or they end a sentence */
const isLine = (words: Word[]) =>
  chordsOn(words.slice(1)).length > 0 ||
  (chordsOn(words).length > 0 &&
    /[.!?]["”’)]*\s*$/.test(words.flatMap(word => word.pieces.map(piece => piece.text)).join('')))

/** The most words sung into a section from the bars before it */
const MOST_OPENING_WORDS = 8

/**
 * The opening words of a section are often printed in the last bar of another: of the one before it, or of a chorus that goes back to the
 * next verse. Where the ChordPro begins a section with the last words of this one, and does not sing them here, they are put at the start of
 * the section they open. Where that one has them already (each time round has its own), they are left out here, and the chords on them stay.
 * The last of them may be a part of a word that ends in the section they open ("the ri" for "the river").
 */
function placeOpenings(sections: ReadSection[], chart: ChartIndex) {
  const keys = sections.map(({ words }) => words.map(w => unelide(w.raw)))
  const starts = (list: string[], at: number, run: string[]) =>
    run.length > 0 && run.every((key, i) => list[at + i] === key)
  const endsWith = (list: string[], run: string[]) => starts(list, list.length - run.length, run)
  const moves: { from: ReadSection; count: number; to: ReadSection[] }[] = []
  sections.forEach((from, n) => {
    const mine = keys[n] as string[]
    for (let count = Math.min(MOST_OPENING_WORDS, mine.length - 1); count > 0; count--) {
      const tail = mine.slice(-count)
      if (follows(chart, mine[mine.length - count - 1] as string, tail[0] as string)) continue
      const cut = chart.vocabulary.has(tail[count - 1] as string) ? null : tail.pop()
      if (endsWith(from.matched?.lines.flat().map(w => w.key) ?? [], tail)) {
        // (the ChordPro ends this section with them too: they are its own, unless they are here twice)
        if (!endsWith(mine.slice(0, -count), tail)) break
      }
      const opened = sections.flatMap((to, k) => {
        const theirs = to.matched?.lines.flat().map(w => w.key) ?? []
        const own = keys[k] as string[]
        if (!starts(theirs, 0, tail)) return []
        if (cut) {
          const whole = theirs.slice(0, count)
          return whole[count - 1]?.startsWith(cut) && starts(own, 0, whole)
            ? [{ to, has: true }]
            : []
        }
        // (first: where the opening words are sung again and again, what comes after them looks the same with or without them)
        if (starts(own, 0, theirs.slice(0, count + 1))) return [{ to, has: true }]
        return starts(theirs, count, own.slice(0, 2)) ? [{ to, has: false }] : []
      })
      const to = opened.filter(({ has }) => !has).map(({ to }) => to)
      if (!to.length && (!opened.length || isLine(from.words.slice(-count)))) continue
      moves.push({ from, count, to })
      break
    }
  })
  // (all are found before any is moved, so each section is looked at as the sheet has it)
  const opened = new Set<ReadSection>()
  for (const { from, count, to } of moves) {
    const lacking = to.filter(section => !opened.has(section))
    // (another go of the same words has opened it: they are said twice, but no line is lost)
    if (!lacking.length && isLine(from.words.slice(-count))) continue
    const words = from.words.splice(-count)
    if (!lacking.length) from.played = chordsOn(words)
    from.ends.splice(-count)
    from.ends[from.ends.length - 1] = true
    for (const section of lacking) {
      opened.add(section)
      section.words.unshift(...words.map(w => ({ ...w, pieces: w.pieces.map(p => ({ ...p })) })))
      section.ends.unshift(...words.map(() => false))
    }
  }
}

/** The first letter of a word, as a capital or not */
function setCapital(word: Word, capital: boolean) {
  const piece = word.pieces.find(p => /\p{L}/u.test(p.text))
  if (piece)
    piece.text = piece.text.replace(/\p{L}/u, letter =>
      capital ? letter.toUpperCase() : letter.toLowerCase()
    )
}

/** Whether a sentence ends with one word and the next starts another, as the sheet writes them: "the end. So" */
function sentenceEnds(word: Word, next: Word): boolean {
  const text = (w: Word) => w.pieces.map(p => p.text).join('')
  if (word.raw === next.raw) return false
  return /[.!?]["'”’)\]]*$/.test(text(word).trim()) && /^\P{L}*\p{Lu}/u.test(text(next))
}

/** One section, with the ChordPro's layout */
function reconcileSection(
  section: DerivedSection,
  { words, ends: generatorEnds, matched, played }: ReadSection,
  chart: ChartIndex
): LaidOutSection {
  const theirs = lineEndsOf(matched)
  const anchors = alignWords(
    words.map(w => unelide(w.raw)),
    theirs.keys
  )
  takeNearMisses(words, anchors, theirs.surfaces, theirs.keys)
  const carried = new Map(anchors.map(([mine, their]) => [mine, theirs.ends[their] as boolean]))
  // (asked before the capitals are the chart's)
  const sentences = words.map((word, i) => sentenceEnds(word, words[i + 1] ?? word))
  // (the sheet has a capital where a sentence starts, and a chart where a line does)
  for (const [mine, their] of anchors)
    setCapital(words[mine] as Word, /^\P{L}*\p{Lu}/u.test(theirs.surfaces[their] as string))
  const lines: DerivedWord[][] = []
  let line: DerivedWord[] = []
  words.forEach((word, i) => {
    if (!line.length) setCapital(word, true)
    line.push(...word.pieces)
    const next = words[i + 1]
    let end = generatorEnds[i] as boolean
    if (next) {
      const pair = `${unelide(word.raw)} ${unelide(next.raw)}`
      const atEnd = chart.lineEnds.has(pair)
      const inside = chart.insideLines.has(pair)
      if (atEnd && !inside) end = true
      else if (inside && !atEnd) end = false
      // (words the chart has nowhere: a new sentence is a new line)
      else if (!inside && !atEnd && sentences[i]) end = true
      else end = carried.get(i) ?? end
    }
    if (end || !next) {
      lines.push(line)
      line = []
    }
  })
  const [next = [], ...later] = section.after ?? []
  return {
    ...section,
    lines,
    ...(played.length ? { after: [[...played, ...next], ...later] } : {}),
    chartLabel: matched ? matched.label : null,
  }
}

/**
 * The generated sections with the layout of the song's SongSelect ChordPro: where its lines end, how its words are spelt, and the
 * words the sheet prints in two pieces. Their names stay the sheet's. A section with no match in the ChordPro is left as it was made.
 */
export function reconcileChordPro(sections: DerivedSection[], chordpro: string): LaidOutSection[] {
  const chart = indexChart(chordpro)
  const read = sections.map(section => (section.lyrical ? readSection(section, chart) : null))
  placeOpenings(
    read.filter(each => each !== null),
    chart
  )
  return sections.map((section, i) => {
    const words = read[i]
    return words ? reconcileSection(section, words, chart) : section
  })
}
