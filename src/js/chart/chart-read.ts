/**
 * A ChordPro chart read once into a typed form (`docs/RECONCILE.md`, "What the readers learnt"): a section's label is a kind, a
 * number, a variant and a note; a bracket is a chord, a chord in brackets, no chord, a bar line, a repeat sign or a beat; a line is
 * sung or a line of bars; a key change is the key of the sections after it. Every character of the file is kept, so that
 * `writeChart` gives back exactly what was read, and `toParsedChart` gives what `ChordProParser` does.
 *
 * Nothing here reads or writes stored data, and the same text always gives the same form.
 */

import type { ChartLine, ChartMetadata, ChartSection, ParsedChart } from '../data-types.ts'
import { addCredit } from './credits.ts'
import { CHORDS_ONLY, SHEET_PART } from './parser.ts'
import { type Label, parseLabel } from './section-label.ts'
import { type PartOfSheet, placesOf, readPart } from './section-place.ts'
import {
  DEFAULT_NASHVILLE_MINOR,
  type NashvilleMinor,
  normalizeSongChordsToStandard,
} from './transpose.ts'

const ROOT = '(?:[A-G][#b♯♭]?|[#b♯♭]?[1-7])'
/** A chord's name: a root (a letter, or a Nashville number), what is built on it, and perhaps a bass. `parseChord` takes any
 * letter A to G with anything after it as a chord ("Ancient of"), so a chord is checked against this first */
const CHORD = new RegExp(
  String.raw`^${ROOT}(?:maj|min|dim|aug|sus|add|no|omit|alt|m|M|ø|°|o|\+|-|[0-9]|\(|\)|#|b|♯|♭)*(?:\/${ROOT})?$`
)

/** What a bracket holds */
export type Mark =
  | { type: 'chord'; chord: string; optional: boolean; footnote?: number }
  | { type: 'no-chord'; optional: boolean }
  | { type: 'bar' }
  | { type: 'double-bar' }
  | { type: 'repeat-start' }
  | { type: 'repeat-end' }
  | { type: 'beat' }
  /** `[*]`: a mark for a footnote, `footnote` how many stars */
  | { type: 'footnote'; footnote: number }
  | { type: 'empty' }
  | { type: 'unknown' }

export type Piece = { type: 'words'; text: string } | { type: 'mark'; raw: string; mark: Mark }

/** `{name: value}`: `raw` is what is between the braces, exactly */
export interface Directive {
  type: 'directive'
  raw: string
  /** Before the colon, trimmed; the whole of `raw`, trimmed, for one with no colon */
  name: string
  /** After the colon, trimmed; null for one with no colon */
  value: string | null
}

/** A line of the file. `indent` and `trail` are the white space around it, `eol` what ends it */
export type SourceLine = { indent: string; trail: string; eol: string } & (
  | { type: 'blank' }
  | { type: 'directives'; parts: (Directive | { type: 'text'; text: string })[] }
  | { type: 'content'; pieces: Piece[] }
  | { type: 'trailer'; text: string }
)

export interface ReadLine {
  /** Sung: it has words. Bars: only chords, bar lines and the like */
  kind: 'sung' | 'bars'
  pieces: Piece[]
  /** Which of `ReadChart.source` it is */
  source: number
}

export interface ReadSection {
  label: Label | null
  /**
   * The key the section is in: the chart's, or the last `{keychange}` before it, on its label's line, or after its label before
   * any line (as `ChordProParser` reads it)
   */
  key: string | null
  /** That `{keychange}`, where there was one: null for a section in the chart's own key */
  keyChange: string | null
  lines: ReadLine[]
  /** `{x_chordless_chords_only: yes}`: its words are not the song's (`ChartSection.chordsOnly`) */
  chordsOnly?: true
  /** `{x_chordless_part: 9/2}`: the part of the lead sheet it was made from, the bar its box starts at and its row, from 1 */
  part?: PartOfSheet
  /** Text after the label's directive on its line, trimmed: `{comment: Chorus} (first time a cappella)` (in `label.note` too) */
  after: string | null
  /** Which of `ReadChart.source` holds its label (null for lines before any label) */
  source: number | null
}

export interface ReadChart {
  source: SourceLine[]
  /** Every directive but those of a section (a label, `{x_chordless_chords_only}`), in order: a later one of the same name wins, as in `ChordProParser` */
  directives: Directive[]
  sections: ReadSection[]
  /** The CCLI lines at the end (from `CCLI Song #` on), not blank */
  trailer: string[]
  ccliSongNumber: string | null
}

/** What a bracket holds: `[|]`, `[||:]`, `[.]`, `[N.C.]`, `[(D)]`, `[F2(no3)]` */
export function readMark(raw: string): Mark {
  const text = raw.trim()
  if (!text) return { type: 'empty' }
  if (text === '|') return { type: 'bar' }
  if (text === '||') return { type: 'double-bar' }
  if (text === '||:') return { type: 'repeat-start' }
  if (text === ':||') return { type: 'repeat-end' }
  if (text === '.' || text === '/') return { type: 'beat' }
  if (/^\*+$/.test(text)) return { type: 'footnote', footnote: text.length }
  const optional = /^\(.*\)$/.test(text) && !/^\([^()]*\)[^()]+\(/.test(text)
  const inner = optional ? text.slice(1, -1).trim() : text
  if (/^N\.?C\.?$/i.test(inner)) return { type: 'no-chord', optional }
  // (`Ab/C**`: a chord with a footnote)
  const stars = /\*+$/.exec(inner)?.[0].length ?? 0
  const chord = stars ? inner.slice(0, -stars) : inner
  if (!CHORD.test(chord)) return { type: 'unknown' }
  return stars
    ? { type: 'chord', chord, optional, footnote: stars }
    : { type: 'chord', chord, optional }
}

/** A line's words and brackets. A `[` with no `]` before the next `[` (or the end) is words, as `ChordProParser` reads it */
function readPieces(text: string): Piece[] {
  const pieces: Piece[] = []
  const words = (more: string) => {
    const last = pieces.at(-1)
    if (last?.type === 'words') last.text += more
    else if (more) pieces.push({ type: 'words', text: more })
  }
  let i = 0
  while (i < text.length) {
    const open = text.indexOf('[', i)
    if (open < 0) {
      words(text.slice(i))
      break
    }
    words(text.slice(i, open))
    const close = text.indexOf(']', open + 1)
    const next = text.indexOf('[', open + 1)
    if (close < 0 || (next >= 0 && next < close)) {
      words(text.slice(open, next < 0 ? text.length : next))
      i = next < 0 ? text.length : next
      continue
    }
    const raw = text.slice(open + 1, close)
    pieces.push({ type: 'mark', raw, mark: readMark(raw) })
    i = close + 1
  }
  return pieces
}

function directive(raw: string): Directive {
  const colon = raw.indexOf(':')
  return colon < 0
    ? { type: 'directive', raw, name: raw.trim(), value: null }
    : {
        type: 'directive',
        raw,
        name: raw.slice(0, colon).trim(),
        value: raw.slice(colon + 1).trim(),
      }
}

const GROUPS = /^(?:\{[^{}]*\}\s*){2,}$/
const LABEL_WITH_NOTE = /^\{comment:([^}]*)\}(\s*)(\S.*)$/

/** The parts of a line of directives: two or more `{...}` read as each, else one, as `ChordProParser` reads it */
function directiveParts(body: string): (Directive | { type: 'text'; text: string })[] | null {
  const groups = (text: string) =>
    [...text.matchAll(/(\{([^{}]*)\})|(\s+)/g)].map(match =>
      match[1] !== undefined
        ? directive(match[2] as string)
        : { type: 'text' as const, text: match[3] as string }
    )
  if (GROUPS.test(body)) return groups(body)
  const withNote = LABEL_WITH_NOTE.exec(body)
  if (withNote) {
    const [, label = '', gap = '', after = ''] = withNote
    // (`{comment: Chorus 2} {keychange: D}` is two directives, read as GROUPS above: what follows a label here is a note)
    return [directive(`comment:${label}`), { type: 'text', text: gap + after }]
  }
  if (body.startsWith('{') && body.endsWith('}')) return [directive(body.slice(1, -1))]
  return null
}

function sourceLines(content: string): SourceLine[] {
  const split = content.split(/(\r\n?|\n)/)
  const lines: SourceLine[] = []
  let inTrailer = false
  for (let i = 0; i < split.length; i += 2) {
    const line = split[i] as string
    const eol = split[i + 1] ?? ''
    const indent = line.slice(0, line.length - line.trimStart().length)
    const body = line.slice(indent.length).trim()
    const trail = body ? line.slice(indent.length + body.length) : ''
    const around = { indent: body ? indent : line, trail, eol }
    if (body.startsWith('CCLI Song #')) inTrailer = true
    if (inTrailer && body) {
      lines.push({ ...around, type: 'trailer', text: body })
      continue
    }
    if (!body) {
      lines.push({ ...around, type: 'blank' })
      continue
    }
    const parts = directiveParts(body)
    lines.push(
      parts
        ? { ...around, type: 'directives', parts }
        : { ...around, type: 'content', pieces: readPieces(body) }
    )
  }
  return lines
}

const hasWords = (pieces: Piece[]) =>
  pieces.some(piece => piece.type === 'words' && /[\p{L}\p{N}]/u.test(piece.text))

/** A line with nothing in it: only empty brackets, `[]` (`ChordProParser` keeps no such line) */
const empty = (line: ReadLine) => line.pieces.every(piece => piece.type === 'mark' && !piece.raw)

export function readChart(content: string): ReadChart {
  const source = sourceLines(content)
  const directives: Directive[] = []
  const sections: ReadSection[] = []
  const trailer: string[] = []
  let key: string | null = null
  let change: string | null = null
  let current: ReadSection | null = null
  source.forEach((line, index) => {
    if (line.type === 'trailer') trailer.push(line.text)
    else if (line.type === 'content') {
      if (!current) {
        current = { label: null, key, keyChange: change, lines: [], after: null, source: null }
        sections.push(current)
      }
      current.lines.push({
        kind: hasWords(line.pieces) ? 'sung' : 'bars',
        pieces: line.pieces,
        source: index,
      })
    } else if (line.type === 'directives') {
      const second = line.parts.length === 2 ? line.parts[1] : undefined
      // (a label's note: what LABEL_WITH_NOTE found, never blank)
      const after = second?.type === 'text' ? second.text.trim() : null
      for (const part of line.parts) {
        if (part.type !== 'directive') continue
        if (part.name === 'comment' && part.value !== null) {
          current = {
            label: parseLabel(part.value, after),
            key,
            keyChange: change,
            lines: [],
            after,
            source: index,
          }
          sections.push(current)
        } else if (part.name === CHORDS_ONLY && part.value !== null) {
          if (current && part.value === 'yes') current.chordsOnly = true
        } else if (part.name === SHEET_PART && part.value !== null) {
          const said = readPart(part.value)
          if (current && said) current.part = said
        } else if (part.value !== null && part.name) {
          directives.push(part)
          if (part.name === 'key' && key === null && !sections.length) key = part.value
          if (part.name === 'keychange' && part.value) {
            key = change = part.value
            // (and the key of the section it is in, if that has no lines yet: a change on or just after its label)
            if (current?.lines.every(empty)) {
              current.key = key
              current.keyChange = change
            }
          }
        }
      }
    }
  })
  // (the last line that gives one, as ChordProParser reads it)
  const numbers = trailer.map(line =>
    line.startsWith('CCLI Song #') ? /CCLI Song # (\d+)/.exec(line)?.[1] : undefined
  )
  return {
    source,
    directives,
    sections,
    trailer,
    ccliSongNumber: numbers.findLast(Boolean) ?? null,
  }
}

const pieceText = (piece: Piece) => (piece.type === 'words' ? piece.text : `[${piece.raw}]`)

/** The file again, exactly as it was read */
export function writeChart(chart: ReadChart): string {
  return chart.source
    .map(line => {
      let body = ''
      if (line.type === 'trailer') body = line.text
      else if (line.type === 'content') body = line.pieces.map(pieceText).join('')
      else if (line.type === 'directives')
        body = line.parts.map(part => (part.type === 'text' ? part.text : `{${part.raw}}`)).join('')
      return line.indent + body + line.trail + line.eol
    })
    .join('')
}

/** `ChordProParser`'s segments of a line: a chord with the words after it, the words before any chord with none */
function segmentsOf(pieces: Piece[]): ChartLine {
  const segments: ChartLine['segments'] = []
  let chord = ''
  let lyrics = ''
  const push = () => {
    if (chord || lyrics) segments.push({ chord, lyrics: lyrics.replace(/ {2,}/g, ' ') })
  }
  for (const piece of pieces) {
    if (piece.type === 'words') lyrics += piece.text
    else {
      push()
      chord = piece.raw
      lyrics = ''
    }
  }
  push()
  return { segments }
}

/** What `ChordProParser` gives for the same text: the shape the rest of the app reads */
export function toParsedChart(
  chart: ReadChart,
  minor: NashvilleMinor = DEFAULT_NASHVILLE_MINOR
): ParsedChart {
  const metadata: ChartMetadata = {}
  for (const { name, value } of chart.directives)
    if (value !== null && !addCredit(metadata, name, value)) metadata[name] = value
  if (chart.ccliSongNumber) metadata.ccliSongNumber = chart.ccliSongNumber
  if (chart.trailer.length) metadata.ccliTrailer = chart.trailer.join('\n')
  const places = placesOf(chart.sections.map(section => section.part))
  const sections: ChartSection[] = chart.sections.map((section, i) => {
    const label = section.label?.text ?? null
    // (in the order ChordProParser makes them: label, note, lines)
    const out: ChartSection = section.after
      ? { type: 'section', label, note: section.after, lines: [] }
      : { type: 'section', label, lines: [] }
    if (section.keyChange) out.key = section.keyChange
    if (section.chordsOnly) out.chordsOnly = true
    if (places[i] !== i) out.place = places[i]
    if (section.part) out.part = section.part
    for (const each of section.lines) {
      const parsed = segmentsOf(each.pieces)
      if (parsed.segments.length) out.lines.push(parsed)
    }
    return out
  })
  const parsed: ParsedChart = { metadata, sections }
  if (parsed.metadata.key) normalizeSongChordsToStandard(parsed, parsed.metadata.key, minor)
  return parsed
}
