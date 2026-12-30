/**
 * How many chords of a chart are not what another chart of the song has there (docs/PDF_CHARTS.md, "How different"): what a person is told, and
 * what is suggested to them, when a chart from a PDF comes for a song they have. It is a count and not a share, as four other chords make another
 * arrangement of a long song too (the owner, 2026-12-30).
 *
 * Only lines with the same words in both are compared, in whatever key each is, and by the order of their chords: one that is typed a word
 * late is the same chord. What the other chart has and this one leaves out is no difference, as such charts leave out much. Pure.
 */
import { type Piece, readChart } from './chart-read.ts'
import { noteToSemitone } from './transpose.ts'

interface Placed {
  /** How many letters of the chart are before it */
  at: number
  /** As it is written */
  name: string
  root: number
  /** The note it stands on: its bass, or else its root */
  low: number
  isMinor: boolean
}

interface SungLine {
  text: string
  letters: string
  from: number
  chords: Placed[]
}

export interface ChordDifferences {
  /** Chords that are not the other chart's: a relative minor or major is half of one, and a line that is sung again is counted once */
  count: number
  /** Each, and the word it is on (empty for one after the last word) */
  places: { chord: string; word: string }[]
  /** How many of the chart's lines have words the other chart has too, and how many lines there are */
  lines: { same: number; all: number }
}

/** A line of fewer letters ("Oh Lord") is found anywhere, and says nothing */
const FEWEST_LETTERS = 8

/** A syllable or two, in letters: a chord that is so far into the next line, or the one before, is where it should be (the owner) */
const NEARLY = 6

const lettersOf = (text: string) =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}]/gu, '')

function placed(piece: Piece, at: number): Placed[] {
  if (piece.type !== 'mark' || piece.mark.type !== 'chord') return []
  const { chord } = piece.mark
  const [, note, rest, bass] = /^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/.exec(chord) ?? []
  // (one written as a number has no note to compare)
  if (!note) return []
  const root = noteToSemitone(note)
  const isMinor = /^m(?!aj)/.test(rest as string)
  return [{ at, name: chord, root, low: bass ? noteToSemitone(bass) : root, isMinor }]
}

/** The sung lines of a chart, and all its letters and chords in one row */
function sung(chordpro: string) {
  let letters = ''
  const chords: Placed[] = []
  const lines: SungLine[] = []
  for (const section of readChart(chordpro).sections) {
    for (const line of section.lines) {
      const from = letters.length
      const own: Placed[] = []
      let text = ''
      for (const piece of line.pieces) {
        own.push(...placed(piece, letters.length))
        if (piece.type !== 'words') continue
        text += piece.text
        letters += lettersOf(piece.text)
      }
      chords.push(...own)
      lines.push({ text, letters: letters.slice(from), from, chords: own })
    }
  }
  return { letters, chords, lines }
}

/** What it counts for that one chord is where the other is, `shift` semitones up: nothing, a half for its relative, or null for another chord */
function apart(own: Placed, other: Placed, shift: number): number | null {
  const up = (note: number) => (note + shift) % 12
  if (up(other.root) === own.root && other.isMinor === own.isMinor) return 0
  // (the major of a minor, or the minor of a major, is another chord)
  if (up(other.root) === own.root) return null
  // (F#m for D/F#: a plainer chord on the same note)
  if (up(other.low) === own.low) return 0
  if (other.isMinor === own.isMinor) return null
  const [minor, major] = own.isMinor ? [own.root, up(other.root)] : [up(other.root), own.root]
  return (minor + 3) % 12 === major ? 0.5 : null
}

interface Apart {
  count: number
  which: Placed[]
}

/** The least that the chords of a line differ from others in their order, and which do */
function leastApart(own: Placed[], others: Placed[], shift: number): Apart {
  const none: Apart = { count: 0, which: [] }
  const and = ({ count, which }: Apart, by: number, chord: Placed): Apart =>
    by ? { count: count + by, which: [...which, chord] } : { count, which }
  // (row[j]: of the chords so far, against the first j of the others)
  let row = [none, ...others.map(() => none)]
  for (const chord of own) {
    const next = [and(row[0] as Apart, 1, chord)]
    others.forEach((other, j) => {
      const by = apart(chord, other, shift)
      const ways = [next[j] as Apart, and(row[j + 1] as Apart, 1, chord)]
      if (by !== null) ways.unshift(and(row[j] as Apart, by, chord))
      next.push(ways.reduce((least, way) => (way.count < least.count ? way : least)))
    })
    row = next
  }
  return row.at(-1) as Apart
}

/** Every place some letters are in others */
function placesOf(letters: string, all: string): number[] {
  const found: number[] = []
  for (let at = all.indexOf(letters); at >= 0; at = all.indexOf(letters, at + 1)) found.push(at)
  return found
}

/** The word of a line that a chord is on */
function wordAt({ text, from }: SungLine, { at }: Placed): string {
  let letters = from
  for (const word of text.split(/\s+/)) {
    letters += lettersOf(word).length
    if (letters > at) return word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '')
  }
  return ''
}

/** The lines of a chart that say something, by their letters: one that is sung again is there once */
function linesOf(chart: ReturnType<typeof sung>): Map<string, SungLine[]> {
  const lines = new Map<string, SungLine[]>()
  for (const line of chart.lines)
    if (line.letters.length >= FEWEST_LETTERS)
      lines.set(line.letters, [...(lines.get(line.letters) ?? []), line])
  return lines
}

/** The fewest lines a chart can be known by in a longer one: a line or two ("Hallelujah, hallelujah") is in many songs */
const FEWEST_LINES = 4

/**
 * Of some charts, the one that is of the same song as a chart by its words, and what share of the lines are in both: null where none has any.
 * Either can be the shorter of the two, as many charts leave out sections, so it is the share of the one that has more of its lines in the other
 */
export function closestByWords<T>(
  chart: string,
  others: { text: string; of: T }[]
): { of: T; share: number } | null {
  const mine = sung(chart)
  const share = (lines: string[], letters: string) =>
    lines.filter(line => letters.includes(line)).length / (lines.length || 1)
  const lines = [...linesOf(mine).keys()]
  let closest: { of: T; share: number } | null = null
  for (const { text, of } of others) {
    const other = sung(text)
    const theirs = [...linesOf(other).keys()]
    const both = Math.max(
      share(lines, other.letters),
      theirs.length < FEWEST_LINES ? 0 : share(theirs, mine.letters)
    )
    if (both > (closest?.share ?? 0)) closest = { of, share: both }
  }
  return closest
}

/** How a chart's chords differ from those of `other`, a chart of the same song */
export function chordDifferences(other: string, chart: string): ChordDifferences {
  const theirs = sung(other)
  const lines = linesOf(sung(chart))
  const same = [...lines].flatMap(([letters, own]) => {
    const places = placesOf(letters, theirs.letters)
    const there = places.map(at =>
      theirs.chords.filter(
        chord => chord.at >= at - NEARLY && chord.at <= at + letters.length + NEARLY
      )
    )
    return places.length ? [{ own, there }] : []
  })
  // (the key either says it is in is not to be trusted: it is what makes the most of the chords the same)
  let least: { count: number; places: ChordDifferences['places'] } | null = null
  for (let shift = 0; shift < 12; shift++) {
    let count = 0
    const places: ChordDifferences['places'] = []
    for (const { own, there } of same) {
      const [line, { which, count: by }] = own
        .flatMap(line =>
          there.map(chords => [line, leastApart(line.chords, chords, shift)] as const)
        )
        .reduce((a, b) => (b[1].count < a[1].count ? b : a))
      count += by
      places.push(...which.map(chord => ({ chord: chord.name, word: wordAt(line, chord) })))
    }
    if (!least || count < least.count) least = { count, places }
  }
  const { count, places } = least as NonNullable<typeof least>
  return { count, places, lines: { same: same.length, all: lines.size } }
}
