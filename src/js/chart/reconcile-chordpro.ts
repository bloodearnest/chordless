/**
 * The ChordPro made from a lead sheet (`derive-chordpro.ts`) takes its layout from the song's SongSelect ChordPro, where there is one
 * (`docs/DERIVED_CHARTS.md`, "The generator"). The words, chords and bars stay the sheet's; what is taken from the ChordPro is what
 * the sheet does not say: where a line ends, how a word is spelt and which have capitals, a word the sheet prints in pieces, and
 * which of two sections the words at the edge between them belong to. Over
 * 137 songs this lifts the lines reproduced exactly from 58% to about 95%.
 *
 * Nothing here reads or writes stored data, and the same inputs always give the same text.
 */

import { marksOf, unmarked } from '../score/syllable-marks.ts'
import type { DerivedSection, DerivedWord } from './derive-chordpro.ts'
import { ChordProParser } from './parser.ts'
import { boxLabel, INSTRUMENTAL } from './section-label.ts'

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
  /** The words it has with a small letter somewhere */
  small: Set<string>
}

/** What a chart writes in brackets that is not sung: "(To Chorus 1b)", "(Ch. 2)", "(2nd Ending)", "(Last x)", "(3.)" */
const DIRECTION =
  /\((?:(?:to\s+)?(?:v(?:erse|mp|s?\.|\s?\d)|pre-?ch|ch(?:orus|\.|\s?\d)|br(?:idge|\.)|(?:tag|end|ending|coda|outro)\b|turn\.|int\.|interlude|instr)|\d+(?:\.|x|(?:st|nd|rd|th)\s+(?:x|time|ending))|last\s+(?:x|time)|repeat\b)[^)]*\)/gi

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
      // (a bar line is between two words: "Singing[|]oh")
      const text = line.segments
        .map(({ chord, lyrics }) => (chord === '|' ? ` ${lyrics}` : lyrics))
        .join('')
      if (/alt(ernate|\.)?\s*lyrics/i.test(text)) continue
      const words = text
        .replace(DIRECTION, ' ')
        // (a word that is sung on: "fin   -   ished")
        .split(/\s-+\s/)
        .map(part => part.trim())
        .join('')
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
  const small = new Set<string>()
  for (const section of sections)
    section.lines.forEach((line, n) => {
      for (const word of line) if (!vocabulary.has(word.key)) vocabulary.set(word.key, word.surface)
      for (const word of line) if (/^\P{L}*\p{Ll}/u.test(word.surface)) small.add(word.key)
      for (const pair of pairsOf(line.map(w => w.key))) insideLines.add(pair)
      const next = section.lines[n + 1]
      const last = line[line.length - 1]
      const first = next?.[0]
      if (last && first) lineEnds.add(`${last.key} ${first.key}`)
    })
  return { sections, vocabulary, lineEnds, insideLines, small }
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

/** In how many pieces a sheet can print a word: "king dom", and Remain's "For ev er" */
const WORD_PIECES = [2, 3]

/**
 * A word the sheet prints in pieces ("king dom") is one, when the ChordPro has it so and never has two of them side by side. A line can have been
 * ended between them, as the first is held long ("fin", "ished"): it ends after the word
 */
function joinSplitWords(words: Word[], ends: boolean[], chart: ChartIndex) {
  const out: Word[] = []
  const outEnds: boolean[] = []
  /** Whether these are the pieces of one word, by the ChordPro */
  const isOne = (pieces: Word[]) =>
    pieces
      .slice(1)
      .every((next, n) => !follows(chart, unelide((pieces[n] as Word).raw), unelide(next.raw))) &&
    chart.vocabulary.has(unelide(pieces.map(({ raw }) => raw).join('')))
  for (let i = 0; i < words.length; ) {
    const count = WORD_PIECES.find(n => i + n <= words.length && isOne(words.slice(i, i + n))) ?? 1
    const parts = words.slice(i, i + count)
    for (const { pieces } of parts.slice(0, -1)) {
      const last = pieces.at(-1) as DerivedWord
      last.text = last.text.trimEnd()
    }
    out.push({
      pieces: parts.flatMap(({ pieces }) => pieces),
      raw: parts.map(({ raw }) => raw).join(''),
    })
    i += count
    outEnds.push(ends[i - 1] as boolean)
  }
  return { words: out, ends: outEnds }
}

/** The fewest letters each half has for a word to be two: a chart has "un til" and "be hold" where a chord is in the middle of a word */
const HALF_LETTERS = 3

/** A word the sheet prints as one ("nev-er-fail-ing") is two, where the ChordPro never has it whole and has the two side by side ("never failing") */
function splitJoinedWords(words: Word[], ends: boolean[], chart: ChartIndex) {
  const out: Word[] = []
  const outEnds: boolean[] = []
  const wordOf = (pieces: DerivedWord[]): Word => ({
    pieces,
    raw: lettersOf(pieces.map(p => p.text).join('')),
  })
  for (const [i, word] of words.entries()) {
    const halves = word.pieces
      .map((_, at) => [wordOf(word.pieces.slice(0, at)), wordOf(word.pieces.slice(at))] as const)
      .find(
        ([a, b]) =>
          Math.min(a.raw.length, b.raw.length) >= HALF_LETTERS &&
          chart.insideLines.has(`${unelide(a.raw)} ${unelide(b.raw)}`)
      )
    if (halves && !chart.vocabulary.has(unelide(word.raw))) {
      const [first, second] = halves
      const last = first.pieces.at(-1) as DerivedWord
      last.text = `${last.text} `
      out.push(first, second)
      outEnds.push(false, ends[i] as boolean)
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
  const written = word.pieces.map(p => p.text).join('')
  const punctuation = punctuationOf(written)
  first.text = `${marksOf(written)}${surface.replace(/[^\w']+$/, '')}${punctuation} `
  for (const piece of word.pieces.slice(1)) piece.text = ''
  word.raw = lettersOf(surface)
}

/**
 * A hyphen that is part of a word, by the ChordPro ("Three-in-One"): the sheet has one between any two syllables, and says nothing of which are kept.
 * Each is put after the syllable it follows
 */
function keepHyphens(word: Word, surface: string) {
  const parts = surface.split(/(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/u).map(lettersOf)
  const ends = new Set(parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('').length))
  let at = 0
  for (const piece of word.pieces) {
    at += lettersOf(piece.text).length
    if (ends.has(at) && !piece.text.endsWith('-')) piece.text += '-'
  }
}

/** A word the sheet spells as the ChordPro spells it with an elision ("ev'ry"): one piece, spelt the ChordPro's way. One of the same letters has the ChordPro's hyphens */
function spellAsChart(words: Word[], chart: ChartIndex) {
  for (const word of words) {
    const surface = chart.vocabulary.get(unelide(word.raw))
    if (!surface) continue
    if (lettersOf(surface) === word.raw) keepHyphens(word, surface)
    else if (word.pieces.length === 1) respell(word, surface)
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
  /** How many of its last words lead back into the repeat (`DerivedSection`) */
  leadsBack: number
  /** Whether it is the sheet's coda, which is come to by a jump: its words are no end of what is printed before it */
  isCoda: boolean
  /** Whether it is played and not sung, by its name (a turnaround, an instrumental) */
  isPlayed: boolean
  /** The chords of the words it ended with that are another section's (`placeOpenings`): they are played with no words */
  played: string[]
}

/** Read a section's words, spelt and joined as the ChordPro has them */
function readSection(section: DerivedSection, chart: ChartIndex): ReadSection {
  const written = wordsOf(section)
  const joinedUp = joinSplitWords(written.words, written.ends, chart)
  const { words, ends } = splitJoinedWords(joinedUp.words, joinedUp.ends, chart)
  spellAsChart(words, chart)
  const { section: match, share } = sectionOf(
    words.map(w => unelide(w.raw)),
    chart
  )
  return {
    words,
    ends,
    matched: share >= 0.5 ? match : null,
    leadsBack: section.leadsBack ?? 0,
    isCoda: section.name === 'CODA',
    isPlayed: boxLabel(section.name).parts.every(({ kind }) => INSTRUMENTAL.has(kind)),
    played: [],
  }
}

const chordsOf = (piece: DerivedWord) => piece.chord.split(' ').filter(chord => chord)

/** The chords on words, but for those of the next section's first bar, which that one has too (`DerivedWord.shared`) */
const chordsOn = (words: Word[]) =>
  words.flatMap(word =>
    word.pieces.flatMap(piece => {
      const chords = chordsOf(piece)
      return chords.slice(0, chords.length - (piece.shared ?? 0))
    })
  )

/** The chords on words that are the next section's as well */
const sharedOn = (words: Word[]) =>
  words.flatMap(word =>
    word.pieces.flatMap(piece => (piece.shared ? chordsOf(piece).slice(-piece.shared) : []))
  )

/** Whether words with a chord on them are a line of their own, and not on their way into another: more than the first has one, or they end a sentence */
const isLine = (words: Word[]) =>
  chordsOn(words.slice(1)).length > 0 ||
  (chordsOn(words).length > 0 &&
    /[.!?]["”’)]*\s*$/.test(words.flatMap(word => word.pieces.map(piece => piece.text)).join('')))

/** The most words of a phrase that is cut between two sections */
const MOST_CUT_WORDS = 8

/** Whether a run of words is in a list, from a place in it */
const runsFrom = (list: string[], at: number, run: string[]) =>
  run.length > 0 && at >= 0 && run.every((key, i) => list[at + i] === key)

const endsWith = (list: string[], run: string[]) => runsFrom(list, list.length - run.length, run)

/** How many times a run of words is in a list */
const timesIn = (list: string[], run: string[]) =>
  list.filter((_, i) => runsFrom(list, i, run)).length

const chartKeysOf = ({ matched }: ReadSection) =>
  matched ? matched.lines.flat().map(word => word.key) : []

/** Keys without those at the end that are of chords alone (a word with no letters) */
const withoutChords = (keys: string[]) => keys.slice(0, keys.findLastIndex(key => key) + 1)

/** The words of a section, without the chords after the last of them */
const keysOf = ({ words }: ReadSection) => withoutChords(words.map(word => unelide(word.raw)))

const copyOf = (word: Word): Word => ({ ...word, pieces: word.pieces.map(p => ({ ...p })) })

/** Two parts of a word as one ("a" and "Gain") */
function joined(start: Word, end: Word): Word {
  const [first, rest] = [copyOf(start), copyOf(end)]
  // (the chords after the first part are played after the whole word)
  const after = first.pieces.findLastIndex(piece => piece.text.trim()) + 1
  const last = first.pieces[after - 1] as DerivedWord
  last.text = last.text.trimEnd()
  setCapital(rest, false)
  return {
    pieces: [...first.pieces.slice(0, after), ...rest.pieces, ...first.pieces.slice(after)],
    raw: start.raw + end.raw,
  }
}

/**
 * The last words of a section are sometimes sung in the first bar of the next one, and the sheet has them in that one ("Lord of", and
 * then an interlude that starts with "all"). Where the ChordPro ends the section before with them, and does not start this one with them,
 * they go back to it. Their chords are played in both: they are the first of the section they were in.
 */
function returnClosings(sections: ReadSection[]) {
  sections.slice(1).forEach((from, n) => {
    if (from.isCoda) return
    const to = sections[n] as ReadSection
    const mine = keysOf(from)
    const own = keysOf(to)
    const theirs = chartKeysOf(to)
    for (let count = Math.min(MOST_CUT_WORDS, mine.length); count > 0; count--) {
      const head = mine.slice(0, count)
      if (runsFrom(chartKeysOf(from), 0, head)) continue
      const whole = [...own.slice(-3), ...head]
      const parts = [
        ...own.slice(-3, -1),
        own[own.length - 1] + (head[0] as string),
        ...head.slice(1),
      ]
      const cut = endsWith(theirs, parts)
      if (!cut && !endsWith(theirs, whole)) continue
      // (it sings them already, and what it ends with is something else)
      const closing = cut ? parts : whole
      if (timesIn(own, closing) >= timesIn(theirs, closing)) continue
      const words = from.words.slice(0, count).map(copyOf)
      // (of the chords before a word, the last is the word's)
      const first = words[0]?.pieces[0] as DerivedWord
      first.chord = first.chord.split(' ').pop() as string
      for (const word of from.words.slice(0, count)) {
        word.raw = ''
        word.pieces = word.pieces
          .filter(piece => piece.chord)
          .map(piece => ({ ...piece, text: '' }))
      }
      // (the chords after its last word come after the words it gets back)
      const at = own.length
      if (cut) to.words[at - 1] = joined(to.words[at - 1] as Word, words.shift() as Word)
      to.words.splice(at, 0, ...words)
      to.ends.splice(at - 1, 0, ...words.map(() => false))
      return
    }
  })
}

/**
 * A section that starts with the words another ends with: whether it has them already, whether it has the rest of the last of them, and how many of them it
 * lacks, where it has the others
 */
interface Opened {
  to: ReadSection
  has: boolean
  cut?: boolean
  lacks?: number
}

/** Whether the last words of a section lead back into the repeat, to its own start: they are no line of it, whatever is played on them */
const isLeadBack = (from: ReadSection, count: number, opened: Opened[]) =>
  count === from.leadsBack && opened.some(({ to }) => to === from)

/**
 * The opening words of a section are often printed in the last bar of another: of the one before it, or of a chorus that goes back to the
 * next verse. Where the ChordPro begins a section with the last words of this one, and does not sing them here, they are put at the start of
 * the section they open. Where that one has them already (each time round has its own), they are left out here, and the chords on them stay.
 * The last of them may be a part of a word that ends in the section they open ("the ri" for "the river"), which may have the rest of it.
 */
function placeOpenings(sections: ReadSection[], chart: ChartIndex) {
  const keys = sections.map(keysOf)
  /** The words at the end of what is left of a section that are another's, and whose */
  const cutFrom = (from: ReadSection, n: number, mine: string[]) => {
    const closing = chartKeysOf(from)
    for (let count = Math.min(MOST_CUT_WORDS, mine.length - 1); count > 0; count--) {
      const at = mine.length - count
      const written = mine.slice(at)
      const cut = chart.vocabulary.has(written[count - 1] as string) ? null : written[count - 1]
      const tail = cut ? written.slice(0, -1) : written
      // (words the ChordPro does sing one after the other are only another section's where the sheet has them here once more than it does)
      const goesOn = follows(chart, mine[at - 1] as string, written[0] as string)
      // (where the ChordPro ends this section part of the way through them, only the words after that are another's)
      const end = closing.slice(-3)
      if (written.some((_, i) => i && runsFrom(mine, at + i - end.length, end))) continue
      if (goesOn && !(from.matched && timesIn(mine, written) > timesIn(closing, written))) continue
      if (endsWith(closing, tail)) {
        // (the ChordPro ends this section with them too: they are its own, unless they are here twice)
        if (!endsWith(mine.slice(0, at), tail)) return null
      }
      const words = from.words.slice(at, mine.length)
      const opened = sections.flatMap((to, k): Opened[] => {
        const theirs = chartKeysOf(to)
        const own = keys[k] as string[]
        const whole = theirs.slice(0, count)
        const last = whole[count - 1]
        // (the rest of the word is where the section starts)
        if (
          k !== n &&
          last === `${written[count - 1]}${own[0]}` &&
          runsFrom(theirs, 0, [...written.slice(0, -1), last, ...own.slice(1, 2)])
        )
          return [{ to, has: false, cut: true }]
        if (cut) {
          if (!last?.startsWith(cut) || !runsFrom(whole, 0, tail.length ? tail : whole)) return []
          // (or it is given them by another, which has the whole of the last: it was finished in this one's first bar)
          const isGiven =
            runsFrom(theirs, count, own.slice(0, 2)) &&
            keys.some((other, i) => i !== n && endsWith(other, whole))
          return isGiven || runsFrom(own, 0, whole) ? [{ to, has: true }] : []
        }
        if (!runsFrom(theirs, 0, tail)) return []
        // (first: where the opening words are sung again and again, what comes after them looks the same with or without them)
        if (runsFrom(own, 0, theirs.slice(0, count + 1))) return [{ to, has: true }]
        if (runsFrom(theirs, count, own.slice(0, 2))) return [{ to, has: false }]
        // (it is led into by some of them the first time, and by all of them again: "Your name", and then "Jesus, Your name")
        const lacks = [...written.keys()].find(
          i => i > 0 && runsFrom(theirs, i, own.slice(0, count - i + 1))
        )
        return k === n && count === from.leadsBack && lacks ? [{ to, has: false, lacks }] : []
      })
      const to = opened.filter(({ has }) => !has)
      if (!to.length && (!opened.length || (isLine(words) && !isLeadBack(from, count, opened))))
        continue
      // (one word is often a section's first by chance: it is one only after the end of a line or a sentence)
      if (!to.length && goesOn && count === 1 && !cut) {
        const text = (from.words[at - 1] as Word).pieces.map(p => p.text).join('')
        if (!from.ends[at - 1] && !/[.!?]["'”’)\]]*\s*$/.test(text)) continue
      }
      return { from, count, to }
    }
    return null
  }
  const moves: { from: ReadSection; count: number; to: Opened[] }[] = []
  sections.forEach((from, n) => {
    // (a first and a second ending may each lead into a section of their own)
    let mine = keys[n] as string[]
    for (let move = cutFrom(from, n, mine); move; move = cutFrom(from, n, mine)) {
      moves.push(move)
      mine = withoutChords(mine.slice(0, -move.count))
    }
  })
  // (all are found before any is moved, so each section is looked at as the sheet has it)
  const opened = new Set<ReadSection>()
  for (const { from, count, to } of moves) {
    const lacking = to.filter(({ to }) => !opened.has(to))
    // (counted from its end: it may have been given its own opening words)
    const place = keysOf(from).length - count
    // (another go of the same words has opened it: they are said twice, but no line is lost)
    const isKept = isLine(from.words.slice(place, place + count)) && !isLeadBack(from, count, to)
    if (to.length && !lacking.length && isKept) continue
    const words = from.words.splice(place, count)
    if (!lacking.length) from.played.unshift(...chordsOn(words))
    from.ends.splice(place, count)
    from.ends[place - 1] = true
    for (const { to: section, cut, lacks } of lacking) {
      opened.add(section)
      const start = words.slice(0, lacks).map(copyOf)
      if (cut) section.words[0] = joined(start.pop() as Word, section.words[0] as Word)
      // (the chords of the bar the last of them ends in are on it now, and are not said again)
      const first = section.words[0]?.pieces[0]
      if (first) {
        const again = chordsOf(first)
        for (const chord of sharedOn(start))
          if (again[0] && unmarked(again[0]) === unmarked(chord)) again.shift()
        first.chord = again.join(' ')
      }
      section.words.unshift(...start)
      section.ends.unshift(...start.map(() => false))
    }
  }
}

/** How many words of a section the ChordPro has to have, one after the other, to say what comes before or after them */
const EDGE_WORDS = 3

/** Take the words from a place in a section to another out of it. Their chords are still played there, with no words */
function takeOut({ words }: ReadSection, from: number, to: number) {
  for (const word of words.slice(from, to)) {
    word.raw = ''
    word.pieces = word.pieces.filter(({ chord }) => chord).map(piece => ({ ...piece, text: '' }))
  }
}

/** Of the chords before the first of some words, the last is the word's: the others are played where the words were */
function lastChordOnly(words: Word[]) {
  const first = words[0]?.pieces[0] as DerivedWord
  first.chord = first.chord.split(' ').pop() as string
}

/** Words that a section lacks at its end, and where the sheet has them */
interface Rest {
  to: ReadSection
  from: ReadSection
  /** Where they are in `from`, and how many */
  place: number
  count: number
  /** Whether the last word of `to` is only the start of the first of them */
  cut: boolean
}

/** What a section stops short of, by the ChordPro: its last words are the ChordPro's, and up to eight more come after them */
function restOf(to: ReadSection, sections: ReadSection[]): Rest | null {
  const theirs = chartKeysOf(to)
  const all = keysOf(to)
  if (to.isPlayed || to.isCoda) return null
  // (a word the sheet cuts at the end of a box: "be", for "belongs")
  for (const cut of [false, true]) {
    const own = cut ? all.slice(0, -1) : all
    const end = own.slice(-EDGE_WORDS)
    const at = theirs.findLastIndex((_, i) => runsFrom(theirs, i, end))
    const rest = theirs.slice(at + end.length)
    if (at < 0 || end.length < EDGE_WORDS || !rest.length || rest.length > MOST_CUT_WORDS) continue
    const part = all.at(-1) as string
    if (cut && !(rest[0] !== part && rest[0]?.startsWith(part))) continue
    for (const from of sections) {
      // (a section that is sung has its own words: only what is over the chords between two is another's, or what the coda has to finish a word)
      if (from === to || !(from.isPlayed || (cut && from.isCoda))) continue
      const keys = keysOf(from)
      const places = [0, keys.length - rest.length]
      const place = from.isPlayed
        ? places.find(at => runsFrom(keys, at, rest))
        : keys.findIndex((_, at) => runsFrom(keys, at, rest))
      if (place !== undefined && place >= 0) return { to, from, place, count: rest.length, cut }
    }
  }
  return null
}

/**
 * The ChordPro says which words a section ends with, and the sheet has them, though it can have them over the chords that come next: the last word of a
 * verse in the first bar of a turnaround (Here Is Love's "blood"). They go back to their section. So do the first words of the next verse, in the turnaround's last
 * bar, which that verse has already. Words that the ChordPro says neither of are the sheet's own (a singer's, on the recording), and stay. No chord is lost
 */
function settleEdges(sections: ReadSection[], chart: ChartIndex) {
  // (nothing leads into a coda, which is come to by a jump)
  const openings = sections
    .filter(({ isPlayed, isCoda }) => !isPlayed && !isCoda)
    .map(each => keysOf(each).join(''))
  /** Whether words are only the start of another section, which has them */
  const isOpening = (run: string[]) =>
    run.length > 0 && openings.some(letters => letters.startsWith(run.join('')))
  const found = sections.flatMap(section => restOf(section, sections) ?? [])
  /** Whether all the words over some chords are the ends of the sections before, and the start of one: with others, they are a singer's */
  const isOthers = (from: ReadSection) => {
    const all = keysOf(from)
    const runs = found
      .filter(rest => rest.from === from)
      .map(({ place, count }) => all.slice(place, place + count))
    // (but for chords with no words)
    let left = all.filter(key => key)
    for (let was = -1; was !== left.length; ) {
      was = left.length
      for (const run of runs) {
        if (runsFrom(left, 0, run)) left = left.slice(run.length)
        if (endsWith(left, run)) left = left.slice(0, -run.length)
      }
    }
    return !left.length || isOpening(left)
  }
  const emptied = new Set(
    found.map(({ from }) => from).filter(from => from.isPlayed && isOthers(from))
  )
  // (all are copied before any is taken out: two verses can have the same last word in one turnaround)
  const moves = found
    .filter(({ from }) => !from.isPlayed || emptied.has(from))
    .map(({ to, from, place, count, cut }) => ({
      to,
      cut,
      words: from.words.slice(place, place + count).map(copyOf),
    }))
  for (const { to, cut, words } of moves) {
    const at = keysOf(to).length
    lastChordOnly(words)
    if (cut) takeOut(to, at - 1, at)
    to.words.splice(at, 0, ...words)
    to.ends.splice(at - 1, 0, ...words.map(() => false))
  }
  // (and a section that starts part of the way into its first line has the rest of it, where that is all there is over the chords of another: "You've been")
  for (const section of sections) {
    const theirs = chartKeysOf(section)
    const start = keysOf(section).slice(0, EDGE_WORDS)
    const at = theirs.findIndex((_, i) => runsFrom(theirs, i, start))
    const lacks = theirs.slice(0, Math.max(0, at))
    const from = sections.find(
      each => each.isPlayed && lacks.length && keysOf(each).join(' ') === lacks.join(' ')
    )
    if (!from || section.isPlayed || start.length < EDGE_WORDS || at > EDGE_WORDS) continue
    const words = from.words.slice(0, at).map(copyOf)
    lastChordOnly(words)
    section.words.unshift(...words)
    section.ends.unshift(...words.map(() => false))
    openings.push(lacks.join(''))
  }
  for (const section of sections) {
    const own = keysOf(section)
    if (emptied.has(section)) {
      takeOut(section, 0, own.length)
      continue
    }
    if (section.isPlayed) {
      // (all that is there is the first few words of a section: "You are ev", into "You are ev’rything")
      if (own.length <= EDGE_WORDS && isOpening(own)) takeOut(section, 0, own.length)
      continue
    }
    // (a few words after all of its own, that are no line of it by their chords or are cut: "I will pro", into "I will proclaim", or the end of the last of them again: "thanksgiving", "ing")
    const end = chartKeysOf(section).slice(-EDGE_WORDS)
    const at = own.findLastIndex((_, i) => runsFrom(own, i, end)) + end.length
    const after = own.slice(at)
    if (
      end.length === EDGE_WORDS &&
      at >= EDGE_WORDS &&
      after.length <= EDGE_WORDS &&
      (!isLine(section.words.slice(at, own.length)) ||
        !chart.vocabulary.has(after.at(-1) as string)) &&
      (isOpening(after) ||
        (!chart.vocabulary.has(after[0] as string) && own[at - 1]?.endsWith(after.join(''))))
    )
      takeOut(section, at, own.length)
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
  /** The words that line up with one within a line of the ChordPro, whose capital is its own */
  const written = new Set(
    anchors.filter(([, their]) => their > 0 && !theirs.ends[their - 1]).map(([mine]) => mine)
  )
  /** The pairs of words that the ChordPro's own section has, in a line or over the end of one */
  const own = new Set(pairsOf(theirs.keys))
  const lines: DerivedWord[][] = []
  let line: DerivedWord[] = []
  /** The first word of the line, and whether so few words are too short a line to end one for */
  let start = 0
  const isShort = (count: number) => count < 2
  words.forEach((word, i) => {
    if (!line.some(piece => piece.text.trim())) setCapital(word, true)
    line.push(...word.pieces)
    const next = words[i + 1]
    let end = generatorEnds[i] as boolean
    if (next) {
      const pair = `${unelide(word.raw)} ${unelide(next.raw)}`
      const atEnd = chart.lineEnds.has(pair)
      const inside = chart.insideLines.has(pair)
      // (a new sentence between words that only another section runs together: "nothing else will do. I just want You", and "that You can do I just want")
      const isNew = matched && sentences[i] && !own.has(pair)
      if (isNew && !isShort(i + 1 - start) && !isShort(words.length - i - 1)) end = true
      else if (atEnd && !inside) end = true
      else if (inside && !atEnd) end = false
      // (words the chart has nowhere: a new sentence is a new line)
      else if (!inside && !atEnd && sentences[i]) end = true
      else end = carried.get(i) ?? end
    }
    // (the sentence goes on after a comma in the chart: a capital that was only for its start, or for the start of a line, is not needed)
    if (next && !end && sentences[i] && !written.has(i + 1) && chart.small.has(unelide(next.raw)))
      setCapital(next, false)
    if (end || !next) {
      lines.push(line)
      line = []
      start = i + 1
    }
  })
  const [next = [], ...later] = section.after ?? []
  return {
    ...section,
    // (a line whose words were another section's, with no chord on them, is none)
    lines: lines.filter(({ length }) => length),
    ...(played.length ? { after: [[...played, ...next], ...later] } : {}),
    chartLabel: matched ? matched.label : null,
  }
}

/**
 * The generated sections with the layout of the song's SongSelect ChordPro: where its lines end, how its words are spelt, and the
 * words the sheet prints in pieces. Their names stay the sheet's. A section with no match in the ChordPro is left as it was made.
 */
export function reconcileChordPro(sections: DerivedSection[], chordpro: string): LaidOutSection[] {
  const chart = indexChart(chordpro)
  const read = sections.map(section => (section.lyrical ? readSection(section, chart) : null))
  const lyrical = read.filter(each => each !== null)
  returnClosings(lyrical)
  placeOpenings(lyrical, chart)
  settleEdges(lyrical, chart)
  return sections.map((section, i) => {
    const words = read[i]
    return words ? reconcileSection(section, words, chart) : section
  })
}
