/**
 * What a chart made from a lead sheet has otherwise than SongSelect's ChordPro of the song, section by section (`docs/DERIVED_CHARTS.md`, "The audit"): the check
 * that the chart was made well. The detector (`chart-diff.ts`) asks something else, whether the two are the same arrangement, and so does not
 * say where a section starts or ends, or what is shorter than about five words: a word in the wrong section is nothing to it.
 *
 * It reads the chart as it is shown. Nothing it says is certain to be wrong: a sheet has words a singer added on the recording, and a ChordPro
 * writes a repeat another way.
 */
import { ChordProParser } from './parser.ts'
import { type ChartIndex, indexChart } from './reconcile-chordpro.ts'
import { boxLabel, INSTRUMENTAL } from './section-label.ts'

export type FlagKind =
  | 'bracket'
  | 'stop'
  | 'unknown-word'
  | 'no-section'
  | 'extra-start'
  | 'extra-middle'
  | 'extra-end'
  | 'missing-start'
  | 'missing-middle'
  | 'missing-end'

export interface Flag {
  /** The section's name, and which it is of the chart's */
  section: string
  index: number
  kind: FlagKind
  /** The words it is about, as letters */
  words: string[]
}

/**
 * Something in a chart that is likely to be wrong, for whoever imports the song to look at: a word or a few that the ChordPro starts or ends a section
 * with, and the section next to it has (`start`, `end`), a part of a word (`part`), or a bracket with no other (`bracket`)
 */
export interface Fault {
  /** The section's name, and which it is of the chart's */
  section: string
  index: number
  kind: 'start' | 'end' | 'part' | 'bracket'
  /** The words, as they are written ('' for a bracket) */
  words: string
}

/** How much of a section's pairs of words a section of the ChordPro has to have to be the one it is of */
const SHARE = 0.4

const lettersOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/^evr/, 'ever')
    .replace(/^heavn/, 'heaven')
    .replace(/^nevr/, 'never')
    .replace(/^ovr/, 'over')

const has = (list: string[], run: string[]) =>
  list.some((_, i) => run.every((word, n) => list[i + n] === word))

/** The places of each list that line up with the other's, by their longest common subsequence */
function aligned(a: string[], b: string[]): [Set<number>, Set<number>] {
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  const at = (i: number, j: number) => (table[i] as Uint16Array)[j] as number
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      (table[i] as Uint16Array)[j] =
        a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
  const [mine, theirs] = [new Set<number>(), new Set<number>()]
  let [i, j] = [0, 0]
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      mine.add(i++)
      theirs.add(j++)
    } else if (at(i + 1, j) >= at(i, j + 1)) i++
    else j++
  }
  return [mine, theirs]
}

/** The runs of a list that are not among some places */
function runsOutside(length: number, places: Set<number>): [number, number][] {
  const runs: [number, number][] = []
  for (let i = 0; i < length; i++) {
    if (places.has(i)) continue
    const last = runs.at(-1)
    if (last && last[1] === i) last[1]++
    else runs.push([i, i + 1])
  }
  return runs
}

const pairsOf = (words: string[]) => new Set(words.slice(1).map((word, i) => `${words[i]} ${word}`))

/** The section of the ChordPro with most of a section's pairs of words, and the shortest of those */
function sectionOf(words: string[], sections: string[][]): string[] | null {
  const mine = [...pairsOf(words)]
  const [best] = sections
    .map(theirs => {
      const pairs = pairsOf(theirs)
      return { theirs, share: mine.filter(pair => pairs.has(pair)).length / mine.length }
    })
    .sort((a, b) => b.share - a.share || a.theirs.length - b.theirs.length)
  return best && best.share >= SHARE ? best.theirs : null
}

/** Where a run of words is in its list */
const placeOf = ([from, to]: [number, number], length: number) =>
  to === length ? 'end' : from === 0 ? 'start' : 'middle'

/** What a chart made from a lead sheet (`made`) has otherwise than the ChordPro */
export function auditChart(made: string, chordpro: string): Flag[] {
  const chart: ChartIndex = indexChart(chordpro)
  const sections = chart.sections
    .map(({ lines }) => lines.flat().map(({ surface }) => lettersOf(surface)))
    .filter(({ length }) => length)
  const known = new Set(sections.flat())
  return new ChordProParser().parse(made).sections.flatMap((each, index): Flag[] => {
    const section = each.label ?? ''
    const text = each.lines.map(({ segments }) => segments.map(({ lyrics }) => lyrics).join(''))
    const words = text
      .join(' ')
      .split(/\s+/)
      .map(lettersOf)
      .filter(word => word)
    if (!words.length) return []
    const flags: Flag[] = []
    const flag = (kind: FlagKind, about: string[] = []) =>
      flags.push({ section, index, kind, words: about })
    const all = text.join('\n')
    if (all.split('(').length !== all.split(')').length) flag('bracket')
    if (text.some(line => /(?<!\.)[.;]\s+\S/.test(line))) flag('stop')
    const isPlayed = boxLabel(section).parts.every(({ kind }) => INSTRUMENTAL.has(kind))
    const theirs = words.length < 3 ? null : sectionOf(words, sections)
    if (!theirs) {
      // (a singer's words over an instrumental are of no section, but a part of a word is nobody's)
      const unknown = words.filter(word => !known.has(word))
      if (unknown.length && !isPlayed) flag('unknown-word', unknown)
      else if (!isPlayed || sections.some(run => run.join('').startsWith(words.join(''))))
        flag('no-section', words)
      return flags
    }
    const [mine, own] = aligned(words, theirs)
    for (const run of runsOutside(words.length, mine)) {
      const about = words.slice(...run)
      const unknown = about.filter(word => !known.has(word))
      if (unknown.length) flag('unknown-word', about)
      else flag(`extra-${placeOf(run, words.length)}`, about)
    }
    for (const run of runsOutside(theirs.length, own)) {
      const about = theirs.slice(...run)
      // (it sings once what the ChordPro writes for each ending, and a coda is only the end of a line)
      if (has(words, about) || /^coda$/i.test(section)) continue
      flag(`missing-${placeOf(run, theirs.length)}`, about)
    }
    return flags
  })
}

/** The most words of a fault at the start or the end of a section: more are a repeat that the ChordPro writes another way */
const FAULT_WORDS = 3
/** What is sung and is no part of a word, though it is how one starts */
const SOUNDS = /^(?:a+h+|o+h*|hey|whoa|woah|yeah)$/

/**
 * What of the audit is likely to be a fault. Over the 137 songs the converter was made with it says something of five, where the audit has
 * more than 200 things to say of 80: people stop reading what is mostly right. Before the converter knew what it does of the edges of sections it said something of 22
 */
export function likelyFaults(made: string, chordpro: string): Fault[] {
  const wordsIn = (text: string) =>
    text
      .replace(/\[[^\]]*\]/g, '')
      .split(/\s+/)
      .map(text => ({ text, letters: lettersOf(text) }))
      .filter(({ letters }) => letters)
  const sections = new ChordProParser()
    .parse(made)
    .sections.map(({ lines }) =>
      wordsIn(lines.map(({ segments }) => segments.map(({ lyrics }) => lyrics).join('')).join('\n'))
    )
  const chart = indexChart(chordpro).sections.flatMap(({ lines }) =>
    lines.flat().map(({ surface }) => ({ text: surface, letters: lettersOf(surface) }))
  )
  const known = new Set(chart.map(({ letters }) => letters))
  const isPart = (word: string) =>
    !known.has(word) &&
    !SOUNDS.test(word) &&
    [...known].some(each => each.startsWith(word) || each.endsWith(word))
  /** Words as somebody wrote them */
  const written = (words: string[], from: { text: string; letters: string }[]) => {
    const at = from.findIndex((_, i) => words.every((word, n) => from[i + n]?.letters === word))
    return from
      .slice(at, at + words.length)
      .map(({ text }) => text)
      .join(' ')
      .replace(/[()]|^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
  }
  const faults = auditChart(made, chordpro).flatMap(({ section, index, kind, words }): Fault[] => {
    const about = { section, index }
    if (kind === 'bracket') return [{ ...about, kind: 'bracket', words: '' }]
    if (words.length > FAULT_WORDS) return []
    if (kind === 'unknown-word') {
      const last = words.at(-1) as string
      return isPart(last)
        ? [
            {
              ...about,
              kind: 'part',
              words: written(words, sections[index] as ReturnType<typeof wordsIn>),
            },
          ]
        : []
    }
    if (kind !== 'missing-start' && kind !== 'missing-end') return []
    // (what is only played has no words to lack)
    if (boxLabel(section).parts.every(part => INSTRUMENTAL.has(part.kind))) return []
    const isBeside = [sections[index - 1], sections[index + 1]].some(beside => {
      const letters = beside?.map(word => word.letters) ?? []
      const run = words.join(' ')
      return (
        letters.slice(0, words.length).join(' ') === run ||
        letters.slice(-words.length).join(' ') === run
      )
    })
    if (!isBeside) return []
    return [
      { ...about, kind: kind === 'missing-end' ? 'end' : 'start', words: written(words, chart) },
    ]
  })
  // (the same section sung again has the same fault)
  return faults.filter(
    (fault, i) =>
      faults.findIndex(
        each =>
          each.section === fault.section && each.kind === fault.kind && each.words === fault.words
      ) === i
  )
}
