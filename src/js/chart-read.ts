/**
 * A ChordPro chart read once into a typed form (`docs/RECONCILE.md`, "The experiment", stage 1): a section's label is a kind, a
 * number, a variant and a note; a bracket is a chord, a chord in brackets, no chord, a bar line, a repeat sign or a beat; a line is
 * sung or a line of bars; a key change is the key of the sections after it. Every character of the file is kept, so that
 * `writeChart` gives back exactly what was read, and `toParsedChart` gives what `ChordProParser` does.
 *
 * Nothing here reads or writes stored data, and the same text always gives the same form.
 */
import type { ChartLine, ChartMetadata, ChartSection, ParsedChart } from './data-types.ts'
import {
  DEFAULT_NASHVILLE_MINOR,
  type NashvilleMinor,
  normalizeSongChordsToStandard,
} from './transpose.ts'

export type SectionKind =
  | 'verse'
  | 'pre-chorus'
  | 'chorus'
  | 'post-chorus'
  | 'bridge'
  | 'intro'
  | 'instrumental'
  | 'interlude'
  | 'turnaround'
  | 'ending'
  | 'outro'
  | 'tag'
  | 'vamp'
  | 'riff'
  | 'coda'
  | 'other'

/** One section a label names: `Chorus 1b` is { kind: chorus, number: 1, variant: b } */
export interface LabelPart {
  kind: SectionKind
  /** The words of the name as written (`Pre Chorus`, `VERSE`, `Yoruba`) */
  name: string
  number: number | null
  /** A letter after the number (`1b`), or alone (`Bridge A`), lower case */
  variant: string | null
}

export interface Label {
  /** The label as written, trimmed */
  text: string
  /** The sections it names: one, or more for `Intro / Turnaround` and `Chorus 1 and 2` */
  parts: LabelPart[]
  /** What the label says beside the name: `(a cappella)`, `- twice`, and the text after the directive */
  note: string | null
  /** A time signature the label gives (`Outro - 5/4`) */
  time: string | null
  /** The parts are sung at once (`Chorus 1 and 2 (sung together)`), not one after the other */
  together: boolean
  /** `~~`: no section of its own, a break in the one before (SongSelect splits a long section into stanzas so) */
  continues: boolean
}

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
  /** Text after the label's directive on its line, trimmed: `{comment: Chorus} (first time a cappella)` (in `label.note` too) */
  after: string | null
  /** Which of `ReadChart.source` holds its label (null for lines before any label) */
  source: number | null
}

export interface ReadChart {
  source: SourceLine[]
  /** Every directive but a label, in order: a later one of the same name wins, as in `ChordProParser` */
  directives: Directive[]
  sections: ReadSection[]
  /** The CCLI lines at the end (from `CCLI Song #` on), not blank */
  trailer: string[]
  ccliSongNumber: string | null
}

const KINDS: [RegExp, SectionKind][] = [
  [/^verse$/, 'verse'],
  [/^pre[- ]?chorus$/, 'pre-chorus'],
  [/^(?:chorus|refrain)$/, 'chorus'],
  [/^post[- ]?chorus$/, 'post-chorus'],
  [/^bridge$/, 'bridge'],
  [/^intro$/, 'intro'],
  [/^(?:instrumental|solo)$/, 'instrumental'],
  [/^interlude$/, 'interlude'],
  [/^turn ?around$/, 'turnaround'],
  [/^ending$/, 'ending'],
  [/^outro$/, 'outro'],
  [/^tag$/, 'tag'],
  [/^vamp$/, 'vamp'],
  [/^riff$/, 'riff'],
  [/^coda$/, 'coda'],
]

/** The names of the kinds written out, for a name cut short (`INSTR`, `TURNAROUN`) */
const SPELT: [string, SectionKind][] = [
  ['verse', 'verse'],
  ['prechorus', 'pre-chorus'],
  ['chorus', 'chorus'],
  ['postchorus', 'post-chorus'],
  ['bridge', 'bridge'],
  ['introduction', 'intro'],
  ['instrumental', 'instrumental'],
  ['interlude', 'interlude'],
  ['turnaround', 'turnaround'],
  ['ending', 'ending'],
  ['outro', 'outro'],
  ['vamp', 'vamp'],
  ['coda', 'coda'],
]

function kindOf(name: string): SectionKind {
  const plain = name.toLowerCase().replace(/\s+/g, ' ').trim()
  const kind = KINDS.find(([pattern]) => pattern.test(plain))?.[1]
  if (kind) return kind
  // (a name cut short, of four letters or more, that begins one kind's name only: `INSTR.` is Instrumental, `INTER` Interlude)
  const letters = plain.replace(/[^a-z]/g, '')
  const begun = letters.length >= 4 ? SPELT.filter(([spelt]) => spelt.startsWith(letters)) : []
  return begun.length === 1 ? (begun[0]?.[1] as SectionKind) : 'other'
}

/** One part of a label: a name, then perhaps a number, a variant letter, or both (`Chorus 1b`, `Bridge A`, `1b`) */
function parsePart(text: string, before: LabelPart | undefined): LabelPart {
  const words = text.split(/\s+/).filter(Boolean)
  let number: number | null = null
  let variant: string | null = null
  const last = words[words.length - 1] as string
  const numbered = /^(\d+)([a-z])?$/i.exec(last)
  if (numbered) {
    number = Number(numbered[1])
    variant = numbered[2]?.toLowerCase() ?? null
    words.pop()
  } else if (words.length > 1 && /^[A-Z]$/.test(last)) {
    variant = last.toLowerCase()
    words.pop()
  }
  // (`Bridge 1a / 1b`, `Chorus 1 and 2`: a number alone is another of the part before)
  if (!words.length && before) return { kind: before.kind, name: before.name, number, variant }
  const name = words.join(' ')
  return { kind: kindOf(name), name, number, variant }
}

/** What a section's label says: `Chorus 1a`, `Bridge 2 (a cappella)`, `Intro / Turnaround`, `Outro - 5/4` */
export function parseLabel(text: string, after: string | null = null): Label {
  let rest = text.trim()
  // (the text after the directive, `(first time a cappella)`, is a note, its brackets left off)
  const afterNote =
    after
      ?.trim()
      .replace(/^\((.*?)\)?$/, '$1')
      .trim() || null
  if (/^~+$/.test(rest)) {
    return { text: rest, parts: [], note: afterNote, time: null, together: false, continues: true }
  }
  const notes: string[] = []
  let time: string | null = null
  const bracketed = /\s*\(([^()]*)\)?\s*$/.exec(rest)
  if (bracketed && bracketed.index > 0) {
    notes.push((bracketed[1] as string).trim())
    rest = rest.slice(0, bracketed.index)
  }
  const dash = /\s+-\s+/.exec(rest)
  if (dash) {
    const said = rest.slice(dash.index + dash[0].length).trim()
    rest = rest.slice(0, dash.index)
    if (/^\d+\/\d+$/.test(said)) time = said
    else notes.unshift(said)
  }
  if (afterNote) notes.push(afterNote)
  const parts: LabelPart[] = []
  for (const piece of rest.split(/\s+\/\s+|\s+(?:and|&)\s+/i)) {
    if (piece.trim()) parts.push(parsePart(piece.trim(), parts.at(-1)))
  }
  const note = notes.filter(Boolean).join('; ') || null
  return {
    text: text.trim(),
    parts,
    note,
    time,
    together: /\btogether\b/i.test(note ?? ''),
    continues: false,
  }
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
  for (const each of chart.directives) if (each.value !== null) metadata[each.name] = each.value
  if (chart.ccliSongNumber) metadata.ccliSongNumber = chart.ccliSongNumber
  if (chart.trailer.length) metadata.ccliTrailer = chart.trailer.join('\n')
  const sections: ChartSection[] = chart.sections.map(section => {
    const label = section.label?.text ?? null
    // (in the order ChordProParser makes them: label, note, lines)
    const out: ChartSection = section.after
      ? { type: 'section', label, note: section.after, lines: [] }
      : { type: 'section', label, lines: [] }
    if (section.keyChange) out.key = section.keyChange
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
