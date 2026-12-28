/**
 * Changing the words of a song on its lead sheet (docs/CHART_EDITOR.md, "Changing words"): which notes each word of the chart is on, and a word
 * that was typed in the place of another. A word goes onto the notes the old one had.
 */
import type { Score } from './score.ts'
import {
  MARKED,
  markNumber,
  type SyllableAt,
  syllableId,
  unmarked,
  withSyllables,
} from './syllable-marks.ts'

/** A word to put in the place of one of the sheet's: what is on each of its notes, and what was shown on them */
export interface WordChange {
  word: SyllableAt[]
  shown: string[]
  to: string[]
}

/** A word of a line that can be changed */
export interface LineWord {
  /** What is on each of its notes */
  parts: string[]
  at: SyllableAt[]
  /** The sections it is sung in, each time it is */
  sungIn: string[]
}

/** A name for a word, to keep things by: no chord has the same */
export const wordId = (at: SyllableAt[]): string => `word ${syllableId(at[0] as SyllableAt)}`

const LETTER = /[\p{L}\p{N}]/u
const lettersOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** A chord, or the text up to the next space or chord */
const ATOM = /\[[^\]]*\]|[^\s[]+/g
const isDirective = (line: string) => line.startsWith('{')
/** The lines of a chart with each chord and piece of words that has any as `change` gives it */
function mapAtoms(text: string, change: (atom: string) => string): string {
  return text
    .split('\n')
    .map(line =>
      isDirective(line)
        ? line
        : line.replace(ATOM, atom =>
            atom.startsWith('[') || LETTER.test(atom) ? change(atom) : atom
          )
    )
    .join('\n')
}
function atomsOf(text: string): string[] {
  const atoms: string[] = []
  mapAtoms(text, atom => {
    atoms.push(atom)
    return atom
  })
  return atoms
}

/** A text cut into pieces that have so many letters each; what is no letter goes with those before it */
function cutByLetters(text: string, counts: number[]): string[] {
  const parts = counts.map(() => '')
  let part = 0
  let left = counts[0] as number
  for (const char of text) {
    if (LETTER.test(char)) {
      while (left === 0 && part < counts.length - 1) left = counts[++part] as number
      left--
    }
    parts[part] += char
  }
  return parts
}

/**
 * The words of a chart with the marks of the syllables they are, from the same chart made with them (`markSyllables`): it can end its lines elsewhere,
 * and write its capitals and commas another way. `syllable` is what the sheet has for a mark now, where a word was changed since the chart was
 * laid out. Null where it has other words
 */
export function markChart(
  text: string,
  made: string,
  syllable: (mark: number) => string
): string | null {
  const marked = atomsOf(made)
  if (atomsOf(text).length !== marked.length) return null
  let n = 0
  let isSame = true
  const result = mapAtoms(text, atom => {
    const from = marked[n++] as string
    if (atom.startsWith('[') || from.startsWith('[')) {
      isSame &&= atom.startsWith('[') && from.startsWith('[')
      return atom
    }
    const marks = [...from.matchAll(MARKED)].map(([, mark = '', run = '']) => ({ mark, run }))
    const runs = [marks.map(({ run }) => run), marks.map(({ mark }) => syllable(markNumber(mark)))]
    const fits = runs.find(each => lettersOf(each.join('')) === lettersOf(atom))
    if (!fits || !marks.length) {
      isSame &&= lettersOf(unmarked(from)) === lettersOf(atom)
      return atom
    }
    const parts = cutByLetters(
      atom,
      fits.map(run => [...lettersOf(run)].length)
    )
    return parts.map((part, i) => `${marks[i]?.mark}${part}`).join('')
  })
  return isSame ? result : null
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

type Typed = Map<string, { to: string; shown: string }>
export const typedSyllables = (changes: WordChange[]): Typed =>
  new Map(
    changes.flatMap(({ word, to, shown }) =>
      word.map((at, i) => [syllableId(at), { to: to[i] as string, shown: shown[i] as string }])
    )
  )

/** A marked chart with these words in it */
export const changeMarked = (text: string, places: SyllableAt[], typed: Typed): string =>
  text.replace(MARKED, (all, mark: string, run: string) => {
    const change = typed.get(syllableId(places[markNumber(mark)] as SyllableAt))
    return change ? `${mark}${fitTo(change.to, change.shown, run)}` : all
  })

/** The sheet with them */
export const changeSyllables = (score: Score, typed: Typed): Score =>
  withSyllables(score, (syllable, at) => {
    const change = typed.get(syllableId(at))
    if (!change) return syllable
    // (it goes on to the next syllable, or not, as before)
    const isJoined = syllable.endsWith('-')
    const own = isJoined ? syllable.slice(0, -1) : syllable
    return `${fitTo(change.to, change.shown, own.trim())}${isJoined ? '-' : ''}`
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

/** Another score's words, on the notes of this one: null where it has others */
export function withWordsOf(score: Score, other: Score): Score | null {
  const shape = ({ measures }: Score) =>
    measures.map(({ voices }) => voices.map(events => events.map(({ kind }) => kind))).join('|')
  if (shape(score) !== shape(other)) return null
  return {
    ...score,
    measures: score.measures.map((measure, bar) => ({
      ...measure,
      voices: measure.voices.map((events, voice) =>
        events.map((each, event) => {
          const from = other.measures[bar]?.voices[voice]?.[event]
          return each.kind === 'note' && from?.kind === 'note'
            ? { ...each, syllables: from.syllables }
            : each
        })
      ),
    })),
  }
}

/** Why what was typed cannot go on a word's notes: it is not one word, where it divides is not known, or it has another number of syllables */
export type WordProblem = 'word' | 'divide' | 'notes'

/** About how many syllables a word has: enough to see that a word is not only spelt another way */
const vowelsIn = (text: string) => (text.match(/[aeiouy]+/gi) ?? []).length

/**
 * A word as it was typed, divided over the notes of the one it is for: at the hyphens the person typed, or where the old one was, if what
 * was changed is within a syllable. Else they are asked: a wrong division would be printed on the sheet, and not noticed
 */
export function divide(typed: string, parts: string[]): string[] | WordProblem {
  const text = typed.trim()
  // (what ChordPro reads as something else is in no word)
  if (!/^[^\s[\]{}#|]+$/.test(text) || !LETTER.test(text) || text.endsWith('-')) return 'word'
  if (parts.length === 1) return [text]
  const hyphened = text.split('-')
  if (hyphened.length === parts.length && hyphened.every(part => LETTER.test(part))) return hyphened
  const old = parts.join('')
  if (hyphened.length > 1 && !old.includes('-')) return 'notes'
  if (vowelsIn(text) !== vowelsIn(old)) return 'divide'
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
    const to = at <= start ? at : text.length - (old.length - at)
    const [isBefore, isAfter] = [at > start, old.length - at > end]
    // (nor where letters were put in between the two: they could be of either)
    if (isBefore ? isAfter : !isAfter && text.length > old.length) return 'divide'
    divided.push(text.slice(from, to))
    from = to
  }
  divided.push(text.slice(from))
  return divided.every(part => LETTER.test(part)) ? divided : 'divide'
}
