/**
 * The sections of a chart that does not mark them as this app reads them (docs/IMPORT_WIZARD.md, "A chart with no sections"). A section is
 * `{comment: Verse 1}` and the lines after it, as SongSelect writes it. Other charts have the name as a line of words, or in ChordPro's own
 * `{start_of_verse}`, and were read as one section with no name. Those are marked here, and nothing else in the text is changed. A chart
 * that names none has them named by a person (`<name-sections>`). Pure: nothing is read or stored.
 */

import type { Score } from '../score/score.ts'
import {
  type Directive,
  type Piece,
  type ReadChart,
  readChart,
  type SourceLine,
  writeChart,
} from './chart-read.ts'
import { deriveSections } from './derive-chordpro.ts'
import { titleOf } from './section-label.ts'

const label = (name: string): Directive => ({
  type: 'directive',
  raw: `comment: ${name}`,
  name: 'comment',
  value: name,
})

/** `{start_of_verse}`, `{soc}`, `{start_of_bridge: Bridge 2}`: what the section is, and what it is called there */
const START = /^(?:start_of_([a-z]+)|so([vcb]))$/i
const SHORT: Record<string, string> = { v: 'verse', c: 'chorus', b: 'bridge' }
/** What starts so and is no section of a song, but something drawn (ChordPro's "delegated" and fixed-width environments) */
const DRAWN = new Set(['tab', 'grid', 'abc', 'ly', 'svg', 'textblock', 'highlight'])

/** The name a start of a section gives it: `Verse 1` of `{start_of_verse: label="Verse 1"}`, or `Verse` */
function startOf({ name, value }: Directive): { name: string; given: boolean } | null {
  const [, long, short] = START.exec(name) ?? []
  const kind = (long ?? SHORT[short?.toLowerCase() ?? ''])?.toLowerCase()
  if (!kind || DRAWN.has(kind)) return null
  const given = (/\blabel\s*=\s*(["'])(.*?)\1/.exec(value ?? '')?.[2] ?? value ?? '').trim()
  return { name: given || kind.charAt(0).toUpperCase() + kind.slice(1), given: Boolean(given) }
}

/** The one directive a line is, or null */
const directiveOf = (line: SourceLine | undefined): Directive | null => {
  const [part, more] = line?.type === 'directives' ? line.parts : []
  return part?.type === 'directive' && !more ? part : null
}

const textOf = (piece: Piece) => (piece.type === 'words' ? piece.text : `[${piece.raw}]`)
const isBar = (piece: Piece) =>
  piece.type === 'words'
    ? !/[\p{L}\p{N}]/u.test(piece.text)
    : piece.mark.type !== 'unknown' && piece.mark.type !== 'empty'

/** The section a line of a song names, and what is played on the same line after it (`Intro: [G] [D]`) */
function titled(line: SourceLine): { name: string; rest: Piece[] } | null {
  const directive = directiveOf(line)
  if (directive) {
    // (the short name of a comment, and the kinds of one that differ only in how they are drawn)
    const isComment = /^(?:c|ci|cb|comment_italic|comment_box)$/i.test(directive.name)
    const name = isComment && titleOf(directive.value ?? '')
    return name ? { name, rest: [] } : null
  }
  if (line.type !== 'content') return null
  const whole = titleOf(line.pieces.map(textOf).join(''))
  if (whole) return { name: whole, rest: [] }
  const [first, ...rest] = line.pieces
  const name = first && rest.length && rest.every(isBar) && titleOf(textOf(first))
  if (!name) return null
  // (the space after the name is not the line's)
  const [gap, ...played] = rest
  return { name, rest: gap?.type === 'words' && !gap.text.trim() ? played : rest }
}

const isLabel = (line: SourceLine | undefined) =>
  line?.type === 'directives' &&
  line.parts.some(part => part.type === 'directive' && part.name === 'comment' && part.value)

/** The chart with every section it names marked as one. The same text where there is nothing to mark */
export function markSections(chordpro: string): string {
  const chart = readChart(chordpro)
  // (a blank line between a name and what starts the section says nothing)
  const lines = chart.source.filter(line => line.type !== 'blank')
  const marked = new Map<SourceLine, SourceLine[]>()
  lines.forEach((line, i) => {
    const found = titled(line)
    if (found) {
      const { name, rest } = found
      const eol = line.eol || '\n'
      const head: SourceLine = { ...line, trail: '', type: 'directives', parts: [label(name)] }
      marked.set(
        line,
        rest.length
          ? [
              { ...head, eol },
              { indent: '', trail: line.trail, eol: line.eol, type: 'content', pieces: rest },
            ]
          : [head]
      )
      return
    }
    const directive = directiveOf(line)
    const start = directive && startOf(directive)
    if (!start) return
    // (a name written beside it is the section's: this would make an empty one)
    const isNamed = [lines[i - 1], lines[i + 1]].some(
      beside => beside && (isLabel(beside) || titled(beside))
    )
    if (isNamed && !start.given) return
    marked.set(line, [{ ...line, type: 'directives', parts: [label(start.name)] }])
  })
  if (!marked.size) return chordpro
  return writeChart({ ...chart, source: chart.source.flatMap(line => marked.get(line) ?? line) })
}

/** Whether a chart has a section with a name, and something in it */
export const hasSections = (chordpro: string): boolean =>
  readChart(chordpro).sections.some(section => section.label?.parts.length && section.lines.length)

/** The lines of a chart as they stand together, between blank lines: each the places in the file of its lines */
function stanzas({ source }: ReadChart): number[][] {
  const found: number[][] = []
  let isOpen = false
  source.forEach((line, at) => {
    if (line.type !== 'content') isOpen = false
    else if (isOpen) found.at(-1)?.push(at)
    else {
      found.push([at])
      isOpen = true
    }
  })
  return found
}

/** The words of each stanza of a chart, a line each: its chords for a line that has no words */
export function stanzasOf(chordpro: string): string[][] {
  const chart = readChart(chordpro)
  return stanzas(chart).map(lines =>
    lines.map(at => {
      const { pieces } = chart.source[at] as Extract<SourceLine, { type: 'content' }>
      const words = pieces.map(piece => (piece.type === 'words' ? piece.text : '')).join('')
      return (words.trim() || pieces.map(textOf).join(' ')).replace(/\s+/g, ' ').trim()
    })
  )
}

/** A label that names nothing, which SongSelect writes over a song that is all one section: `{comment: }` */
const isBlankLabel = (line: SourceLine) => {
  const directive = directiveOf(line)
  return directive?.name === 'comment' && !directive.value
}

/** The chart with a section begun at each stanza that is given a name: one with none (null) goes on the section before it */
export function nameStanzas(chordpro: string, names: (string | null)[]): string {
  const chart = readChart(chordpro)
  const named = new Map(stanzas(chart).map(([first], i) => [first, names[i]]))
  const eol = chart.source.find(line => line.eol)?.eol ?? '\n'
  return writeChart({
    ...chart,
    source: chart.source.flatMap((line, at): SourceLine[] => {
      if (isBlankLabel(line)) return []
      const name = named.get(at)
      return name
        ? [{ indent: '', trail: '', eol, type: 'directives', parts: [label(name)] }, line]
        : [line]
    }),
  })
}

/**
 * A chart that has arrived, with its sections marked: those it names, or else the one section its lead sheet has. A sheet with more does not say
 * where in the chart each begins, so that is left for a person
 */
export function withSections(chordpro: string, score: Score | null): string {
  const marked = markSections(chordpro)
  if (!score || hasSections(marked)) return marked
  const [only, more] = deriveSections(score)
  if (!only?.lyrical || more) return marked
  // (words with no name over them are a verse, as the lead sheet's own chart says: `toChordPro`)
  const name = (only.name || 'Verse').toLowerCase()
  return nameStanzas(marked, [
    name.replace(/(?<![\p{L}\p{N}'])\p{L}/gu, first => first.toUpperCase()),
  ])
}

/** What a section can be called, as it is written in a chart: the names that are read again (`section-label.ts`), the most usual first */
export const SECTION_NAMES = [
  'Verse',
  'Pre-Chorus',
  'Chorus',
  'Bridge',
  'Intro',
  'Instrumental',
  'Interlude',
  'Turnaround',
  'Tag',
  'Outro',
  'Ending',
  'Refrain',
  'Post-Chorus',
  'Vamp',
] as const

/** What a person calls the stanzas of a chart: a kind for each (`Verse`), or null for one that goes on the section before it */
export type StanzaKind = string | null

/** The names of sections of these kinds, in their order: numbered where there are several of a kind, the same words having the same number */
export function namesOf(kinds: StanzaKind[], words: string[][]): (string | null)[] {
  const plain = (at: number) =>
    (words[at] as string[])
      .join(' ')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  const different = new Map<string, string[]>()
  const numbers = kinds.map((kind, at) => {
    if (kind === null) return 0
    const known = different.get(kind) ?? []
    different.set(kind, known)
    if (!known.includes(plain(at))) known.push(plain(at))
    return known.indexOf(plain(at)) + 1
  })
  return kinds.map((kind, at) =>
    kind !== null && (different.get(kind)?.length ?? 0) > 1 ? `${kind} ${numbers[at]}` : kind
  )
}
