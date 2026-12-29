/**
 * Changing the words of a song on its lead sheet (docs/CHART_EDITOR.md, "Changing words"): which notes each word of the chart is on, and a word
 * that was typed in the place of another. A word goes onto the notes the old one had.
 */
import type { Score, ScoreNote } from './score.ts'
import {
  MARKED,
  markNumber,
  type SyllableAt,
  syllableId,
  unmarked,
  withSyllables,
} from './syllable-marks.ts'

/** What is to be on a note */
export interface SyllableChange {
  at: SyllableAt
  /** What was shown on it, and whether its word went on to the next note */
  shown: string
  wasJoined: boolean
  to: string
  isJoined: boolean
}

/** Words to put in the place of others, on the same notes: they can be more words than those were, or fewer */
export interface WordChange {
  syllables: SyllableChange[]
}

/** A word of a line that can be changed */
export interface LineWord {
  /** What is on each of its notes */
  parts: string[]
  at: SyllableAt[]
  /** The sections it is sung in, each time it is */
  sungIn: string[]
}

const LETTER = /[\p{L}\p{N}]/u
const LETTERS = /[\p{L}\p{N}]/gu
const lettersOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** A chord, or the text up to the next space or chord */
const ATOM = /\[[^\]]*\]|[^\s[]+/g
const isChordAtom = (atom: string) => atom.startsWith('[')

/** What of a chart is played and sung, in order: its lines that are directives are not */
const sungLines = (text: string) => text.split('\n').map(line => (line.startsWith('{') ? '' : line))

/** A letter of a text, or a chord of it, and where it is */
interface Sign {
  line: number
  at: number
  /** '[' for a chord */
  sign: string
}
function signsOf(text: string): Sign[] {
  return sungLines(text).flatMap((words, line) =>
    [...words.matchAll(ATOM)].flatMap(({ 0: atom, index }) =>
      isChordAtom(atom)
        ? [{ line, at: index, sign: '[' }]
        : [...atom.matchAll(LETTERS)].map(letter => ({
            line,
            at: index + letter.index,
            sign: letter[0].toLowerCase(),
          }))
    )
  )
}

/** A piece of a chart that was made with marks: a chord, or a word or a part of one, with the marks in it */
interface MadePiece {
  signs: string
  marks: { mark: string; run: string }[]
}
const madePieces = (made: string): MadePiece[] =>
  sungLines(made).flatMap(line =>
    [...line.matchAll(ATOM)]
      .map(([atom]) =>
        isChordAtom(atom)
          ? { signs: '[', marks: [] }
          : {
              signs: lettersOf(unmarked(atom)),
              marks: [...atom.matchAll(MARKED)].map(([, mark = '', run = '']) => ({ mark, run })),
            }
      )
      .filter(({ signs }) => signs)
  )

/**
 * The words of a chart with the marks of the syllables they are, from the same chart made with them (`markSyllables`): it can end its lines elsewhere,
 * have two words where that has one, and write its capitals and commas another way. `syllable` is what the sheet has for a mark now, where a word
 * was changed since the chart was laid out. Null where it has other words
 */
export function markChart(
  text: string,
  made: string,
  syllable: (mark: number) => string
): string | null {
  const signs = signsOf(text)
  const pieces = madePieces(made)
  const isAt = (from: number, wanted: string) =>
    [...wanted].every((sign, i) => signs[from + i]?.sign === sign)
  /** Where each mark goes, by the sign it is before; those that were tried, and led nowhere, are not tried again */
  const failed = new Set<string>()
  const place = (n: number, from: number): { mark: string; sign: number }[] | null => {
    const piece = pieces[n]
    if (!piece) return from === signs.length ? [] : null
    const key = `${n} ${from}`
    if (failed.has(key)) return null
    const { marks } = piece
    // (as the sheet has it now, or as the chart spells it; one with no mark is on no note)
    const ways = marks.length
      ? [marks.map(({ mark }) => syllable(markNumber(mark))), marks.map(({ run }) => run)].map(
          runs => runs.map(lettersOf)
        )
      : [[piece.signs]]
    for (const runs of ways) {
      const all = runs.join('')
      if (!all || !isAt(from, all)) continue
      const rest = place(n + 1, from + [...all].length)
      if (!rest) continue
      let sign = from
      const own = marks.map(({ mark }, i) => {
        const at = { mark, sign }
        sign += [...(runs[i] as string)].length
        return at
      })
      return [...own, ...rest]
    }
    failed.add(key)
    return null
  }
  const places = place(0, 0)
  if (!places) return null
  const lines = text.split('\n')
  for (const { mark, sign } of places.reverse()) {
    const { line, at } = signs[sign] as Sign
    const words = lines[line] as string
    // (what a word starts with, such as a quotation mark, is its first syllable's)
    const [before] = /[^\s\]]*$/u.exec(words.slice(0, at)) as RegExpExecArray
    const start = LETTER.test(before) ? at : at - before.length
    lines[line] = words.slice(0, start) + mark + words.slice(start)
  }
  return lines.join('\n')
}

interface Cut {
  before: string
  core: string
  after: string
}
/** What is before the first letter, and after the last */
function cut(text: string): Cut {
  const chars = [...text]
  const first = chars.findIndex(char => LETTER.test(char))
  if (first < 0) return { before: '', core: '', after: text }
  const end = chars.findLastIndex(char => LETTER.test(char)) + 1
  return {
    before: chars.slice(0, first).join(''),
    core: chars.slice(first, end).join(''),
    after: chars.slice(end).join(''),
  }
}
const isCapital = (text: string) => /^\p{Lu}/u.test(text)

/**
 * What was typed where `shown` was, as it is to be where `other` is: the same syllable as the sheet writes it, or as another verse does. The
 * capital and the marks around it are that one's own, but for those the person changed
 */
export function fitTo(typed: string, shown: string, other: string): string {
  const [to, was, own] = [cut(typed), cut(shown), cut(other)]
  let { core } = to
  if (
    was.core &&
    isCapital(core) === isCapital(was.core) &&
    isCapital(own.core) !== isCapital(core)
  )
    core = isCapital(own.core)
      ? core.charAt(0).toUpperCase() + core.slice(1)
      : core.charAt(0).toLowerCase() + core.slice(1)
  const before = to.before === was.before ? own.before : to.before
  const after = to.after === was.after ? own.after : to.after
  return `${before}${core}${after}`
}

type Typed = Map<string, SyllableChange>
export const typedSyllables = (changes: SyllableChange[]): Typed =>
  new Map(changes.map(change => [syllableId(change.at), change]))

/** Marks with what is on them, and the chords and the spaces up to the next */
const WITH_GAP = /([\u{F0000}-\u{FFFFD}])([^\s[\u{F0000}-\u{FFFFD}]*)((?:[ \t]|\[[^\]]*\])*)/gu

/** A marked chart with these words in it */
export const changeMarked = (text: string, places: SyllableAt[], typed: Typed): string =>
  text.replace(WITH_GAP, (all, mark: string, run: string, gap: string) => {
    const change = typed.get(syllableId(places[markNumber(mark)] as SyllableAt))
    if (!change) return all
    const { to, shown, wasJoined, isJoined } = change
    const kept = isJoined ? gap.replace(/[ \t]+/g, '') : ` ${gap}`
    return `${mark}${fitTo(to, shown, run)}${isJoined === wasJoined ? gap : kept}`
  })

/** The sheet with them */
export const changeSyllables = (score: Score, typed: Typed): Score =>
  withSyllables(score, (syllable, at) => {
    const change = typed.get(syllableId(at))
    if (!change) return syllable
    const { to, shown, wasJoined, isJoined } = change
    // (it goes on to the next syllable, or not, as before, unless that is what was changed)
    const goesOn = syllable.trim().endsWith('-')
    const own = goesOn ? syllable.trim().slice(0, -1) : syllable.trim()
    return `${fitTo(to, shown, own)}${(isJoined === wasJoined ? goesOn : isJoined) ? '-' : ''}`
  })

/** The words of a line of a marked chart, between its spaces: null for one that is on no note */
export const wordsOfLine = (text: string, places: SyllableAt[]): Pick<LineWord, 'parts' | 'at'>[] =>
  text
    .split(/\s+/)
    .filter(Boolean)
    .map(word => {
      const runs = [...word.matchAll(MARKED)]
      return {
        parts: runs.map(run => run[2] as string),
        at: runs.map(run => places[markNumber(run[1] as string)] as SyllableAt),
      }
    })

/** What a chart shows on a note, and whether its word goes on to the next */
export interface ShownSyllable {
  at: SyllableAt
  shown: string
  isJoined: boolean
}

/** What a marked chart shows on each of its notes, each time it is sung */
export function syllablesIn(text: string, places: SyllableAt[]): ShownSyllable[] {
  return sungLines(text).flatMap(line =>
    wordsOfLine(line.replace(/\[[^\]]*\]/g, ''), places).flatMap(({ parts, at }) =>
      at.map((place, i) => ({
        at: place,
        shown: parts[i] as string,
        isJoined: i < at.length - 1,
      }))
    )
  )
}

/** Another score's words, on the notes of this one: null where it has others */
export function withWordsOf(score: Score, other: Score): Score | null {
  const shape = ({ measures }: Score) =>
    JSON.stringify(
      measures.map(({ voices }) => voices.map(events => events.map(({ kind }) => kind)))
    )
  if (shape(score) !== shape(other)) return null
  return {
    ...score,
    measures: score.measures.map((measure, bar) => ({
      ...measure,
      voices: measure.voices.map((events, voice) =>
        events.map((each, event) => {
          const from = other.measures[bar]?.voices[voice]?.[event] as ScoreNote
          return each.kind === 'note' ? { ...each, syllables: from.syllables } : each
        })
      ),
    })),
  }
}

/** Words as they are given to a person to change: a hyphen is where a word goes on to its next note */
export const withHyphens = (words: Pick<LineWord, 'parts'>[]): string =>
  words.map(({ parts }) => parts.filter(Boolean).join('-')).join(' ')

/**
 * Why the words that were typed cannot go on the notes: `word` is none a chart can hold; a word is on so many notes, and where it divides is not
 * known (`divide`); there is no note for these (`extra`), or none of the words that were there (`missing`); or they are more or fewer than the notes (`notes`)
 */
export interface WordProblem {
  kind: 'word' | 'divide' | 'extra' | 'missing' | 'notes'
  /** The words it is about */
  text: string
  /** How many notes they are to be on, and how many pieces there are */
  notes: number
  pieces: number
}

/** About how many syllables a word has: enough to see that a word is not only spelt another way */
const vowelsIn = (text: string) => (text.match(/[aeiouy]+/gi) ?? []).length

/** A word typed with no hyphens, divided where the old one was, if what was changed is within a syllable: null where it is not known */
function dividedAs(text: string, parts: string[]): string[] | null {
  const old = parts.join('')
  if (vowelsIn(text) !== vowelsIn(old)) return null
  const [a, b] = [text.toLowerCase(), old.toLowerCase()]
  const most = Math.min(a.length, b.length)
  let start = 0
  while (start < most && a[start] === b[start]) start++
  let end = 0
  while (end < most - start && a.at(-1 - end) === b.at(-1 - end)) end++
  const divided: string[] = []
  let from = 0
  let at = 0
  for (const part of parts.slice(0, -1)) {
    at += part.length
    const [isBefore, isAfter] = [at > start, old.length - at > end]
    // (nor where letters were put in between the two: they could be of either)
    if (isBefore ? isAfter : !isAfter && text.length > old.length) return null
    const to = isBefore ? text.length - (old.length - at) : at
    divided.push(text.slice(from, to))
    from = to
  }
  divided.push(text.slice(from))
  return divided.every(part => LETTER.test(part)) ? divided : null
}

type Old = Pick<LineWord, 'parts' | 'at'>

/** Runs of words that were changed, and what is there now: what is the same between them, the longest there is, was not */
function changedRuns(words: Old[], typed: string[]): { from: Old[]; to: string[] }[] {
  const isSame = ({ parts }: Old, text: string) =>
    text === parts.join('') || text === parts.filter(Boolean).join('-')
  // same[i][j]: how many of the words from i on are among those typed from j on
  const same = Array.from({ length: words.length + 1 }, () =>
    new Array<number>(typed.length + 1).fill(0)
  )
  const get = (i: number, j: number) => same[i]?.[j] ?? 0
  for (let i = words.length - 1; i >= 0; i--)
    for (let j = typed.length - 1; j >= 0; j--)
      (same[i] as number[])[j] = isSame(words[i] as Old, typed[j] as string)
        ? get(i + 1, j + 1) + 1
        : Math.max(get(i + 1, j), get(i, j + 1))
  const runs: { from: Old[]; to: string[] }[] = []
  let run: { from: Old[]; to: string[] } = { from: [], to: [] }
  let [i, j] = [0, 0]
  while (i < words.length || j < typed.length) {
    const [word, text] = [words[i], typed[j]]
    if (word && text !== undefined && isSame(word, text)) {
      runs.push(run)
      run = { from: [], to: [] }
      i++
      j++
    } else if (text === undefined || (word && get(i + 1, j) >= get(i, j + 1))) {
      run.from.push(word as Old)
      i++
    } else {
      run.to.push(text)
      j++
    }
  }
  return [...runs, run].filter(({ from, to }) => from.length || to.length)
}

/** What is on each note of a word: whether it goes on to the next */
const joined = (parts: string[]) =>
  parts.map((text, i) => ({ text, isJoined: i < parts.length - 1 }))

/** What was typed in the place of some words, on their notes */
function onNotes(from: Old[], to: string[]): WordChange | WordProblem {
  const notes = from.flatMap(({ parts, at }) =>
    joined(parts).map((part, i) => ({ ...part, at: at[i] as SyllableAt }))
  )
  const pieces = to.map(text => text.split('-'))
  const problem = (kind: WordProblem['kind'], text = to.join(' ')): WordProblem => ({
    kind,
    text,
    notes: notes.length,
    pieces: pieces.flat().length,
  })
  // (what ChordPro reads as something else is in no word)
  const wrong = to.find(
    text => /[[\]{}#|]/.test(text) || !text.split('-').every(part => LETTER.test(part))
  )
  if (wrong !== undefined) return problem('word', wrong)
  if (!from.length) return problem('extra')
  if (!to.length) return problem('missing', from.map(({ parts }) => parts.join('')).join(' '))
  const isEven = pieces.flat().length === notes.length
  // (word for word where there are as many: one typed with no hyphens can be divided as the one it is for)
  const divided =
    isEven || from.length !== to.length
      ? pieces
      : pieces.map((own, i) => {
          const { parts } = from[i] as Old
          return own.length === 1 && parts.length > 1 ? dividedAs(own[0] as string, parts) : own
        })
  const unknown = divided.indexOf(null)
  if (unknown >= 0) {
    const { parts } = from[unknown] as Old
    return { kind: 'divide', text: to[unknown] as string, notes: parts.length, pieces: 1 }
  }
  const typed = divided.flatMap(own => joined(own as string[]))
  if (typed.length !== notes.length) return problem('notes')
  return {
    syllables: notes.map(({ at, text, isJoined }, i) => {
      const own = typed[i] as { text: string; isJoined: boolean }
      return { at, shown: text, wasJoined: isJoined, to: own.text, isJoined: own.isJoined }
    }),
  }
}

/** The words of a line as they were typed (`withHyphens`), on the notes of those it had: each run of words that was changed, or why one cannot be */
export function changeLine(typed: string, words: Old[]): WordChange[] | WordProblem {
  const texts = typed.split(/\s+/).filter(Boolean)
  const changes: WordChange[] = []
  for (const { from, to } of changedRuns(words, texts)) {
    const change = onNotes(from, to)
    if ('kind' in change) return change
    changes.push(change)
  }
  return changes
}
