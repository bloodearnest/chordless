/**
 * A chart as it is laid out on a page, with its chords in a row over the words, as ChordPro (docs/PDF_CHARTS.md). It goes by where each character
 * is drawn: a chord belongs to the syllable that starts under it. Nothing in it is about one program's PDFs but what is said to be. Pure: it is
 * given the characters of the pages (`readPages`, score-pdfjs.ts).
 */
import { titleOf } from '../chart/section-label.ts'
import { isChord } from '../chart/sheet-chart.ts'
import { normaliseKey } from './email-setlist.ts'

/** A character where it is drawn: from `x0` to `x1`, on the baseline `y` (down the page) */
export interface Glyph {
  ch: string
  x0: number
  x1: number
  y: number
  size: number
  font: string
  space: boolean
  /** Which character of its font it is */
  code?: number
}

export interface LaidOutChart {
  chordpro: string
  title: string
  key: string | null
  ccli: string | null
  /** SongSelect made the PDF: it says so at its foot */
  songSelect: boolean
  /** The lines of the page that could be read in more than one way, as they are printed: chords and words in one row */
  unsure: string[]
}

/** Characters with no gap between them, or none but a letter's */
interface Token {
  text: string
  glyphs: Glyph[]
  x0: number
  x1: number
}

interface Row {
  y: number
  size: number
  isBold: boolean
  glyphs: Glyph[]
  tokens: Token[]
  text: string
}

type Kind = 'heading' | 'chords' | 'words' | 'mixed'

/** The font of the notes OnSong lets a person stick on a chart: theirs, and not the song's */
const STUCK_ON = /MarkerFelt/i

/** What is played in a row of chords and is no chord: bar lines, dashes, repeats */
const PLAYED = /^(?:[|:‖/%.\-–—~]+|\(?[x×]\s?\d+\)?|\(?\d+[x×]\)?|\(?N\.?C\.?\)?)$/i
const BAR = /^[|:‖]+$/

/** A chord as charts write them. (`parseChord` takes any word that begins as one, `Gas`, which is right only where the chart says that it is one.
 * A number is taken a figure at a time: a PDF is anybody's, and `\d+` within the repeat takes for ever on a long one) */
const CHORD =
  /^[A-G][#b]?(?:maj|min|dim|aug|sus|add|omit|no|alt|m|M|\+|°|ø|[#b]?\d|\((?:maj|sus|add|omit|no|[#b])?\d+\))*(?:\/[A-G][#b]?)?$/

/** What is printed around a song on every page, and is not in it */
const AROUND =
  /^(?:page \d+(?: of \d+)?|CCLI® Licen[cs]e.*|CCLI Licen[cs]e.*|for use solely with.*|note: reproduction of.*)$/i
const NUMBER = /\bCCLI\s*(?:Song\s*)?#?\s*(\d{4,9})\b/i
const OF_SONGSELECT = /solely with(?:in)? the SongSelect/i
const COPYRIGHT = /^(?:©|\(c\)|copyright\b)/i

/** Names cut short that a bold line can have (`V1:`, `Ch`): never read so in a line that is not, as `B` and `C` are chords */
const SHORT: [RegExp, string][] = [
  [/^v(?:s|rs|er)?\.?\s*(\d*[a-z]?)$/i, 'Verse'],
  [/^(?:pc|pre|pre-?ch)\.?\s*(\d*)$/i, 'Pre-Chorus'],
  [/^ch?(?:or)?\.?\s*(\d*[a-z]?)$/i, 'Chorus'],
  [/^br?\.?\s*(\d*[a-z]?)$/i, 'Bridge'],
]

/** The joined letters of SongSelect's font, which its PDFs give no letters for (the same numbers in every one of 92) */
const JOINED: Record<number, string> = { 236: 'ff', 237: 'fi', 238: 'fl', 239: 'ffi', 240: 'ffl' }
/** What stands for a character that is not known */
const UNKNOWN = '\uFFFD'

const cleaned = ({ ch, font, code }: Glyph) =>
  (ch === '\0' ? (/Open-?Sans/i.test(font) && JOINED[code as number]) || UNKNOWN : ch)
    .replace(/[ﬀ-ﬆ]/g, joined => joined.normalize('NFKC'))
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/ /g, ' ')

/** The characters `lowered` has moved: what is raised beside one is raised with it */
const raised = new WeakSet<Glyph>()

/** Small raised characters (the 2 of `Eb²`) put on the baseline of what they are raised from, so that both are in one row */
function lowered(glyphs: Glyph[]): Glyph[] {
  const sizes = glyphs.map(({ size }) => size).sort((a, b) => a - b)
  /** (a title is no chord: what is beside it, a little higher, is in a row of its own) */
  const largest = 1.4 * (sizes[sizes.length >> 1] as number)
  const byPlace = [...glyphs].sort((a, b) => a.x0 - b.x0)
  const placed: Glyph[] = []
  for (const glyph of byPlace) {
    const base = placed.findLast(
      other =>
        !other.space &&
        // (a font cut down for the PDF can say that its letters are wider than they are)
        glyph.x0 - other.x1 < 0.35 * other.size &&
        glyph.x0 > other.x0 &&
        glyph.x0 - other.x1 > -0.9 * other.size &&
        other.size < largest &&
        other.y - glyph.y > 0.1 * glyph.size &&
        other.y - glyph.y < 0.7 * glyph.size &&
        (other.size > 1.1 * glyph.size || raised.has(other))
    )
    if (!base) placed.push(glyph)
    else {
      const down = { ...glyph, y: base.y }
      raised.add(down)
      placed.push(down)
    }
  }
  return placed
}
const middle = (numbers: number[]) => numbers.sort((a, b) => a - b)[numbers.length >> 1] as number

/**
 * The characters with the widths they are drawn with. A font cut down for a PDF can say that its letters are half as wide again, and the PDF
 * then moves each one back: so a letter's own width is how far the next one is from it, and where none follows, what the others of its font say
 */
function measured(glyphs: Glyph[]): Glyph[] {
  const fonts = new Map<string, Map<string, number[]>>()
  glyphs.forEach((glyph, i) => {
    const next = glyphs[i + 1]
    const said = glyph.x1 - glyph.x0
    if (!next || next.font !== glyph.font || next.y !== glyph.y || said <= 0) return
    const share = (next.x0 - glyph.x0) / said
    if (share <= 0.2 || share > 1.02) return
    const font = fonts.get(glyph.font) ?? new Map<string, number[]>()
    fonts.set(glyph.font, font)
    font.set(glyph.ch, [...(font.get(glyph.ch) ?? []), share])
  })
  const shares = new Map(
    [...fonts].map(([font, letters]) => [font, middle([...letters.values()].flat())])
  )
  return glyphs.map(glyph => {
    const own = fonts.get(glyph.font)?.get(glyph.ch)
    const share = own ? middle(own) : (shares.get(glyph.font) ?? 1)
    return share > 0.95 ? glyph : { ...glyph, x1: glyph.x0 + (glyph.x1 - glyph.x0) * share }
  })
}

/** The characters of a row as words: apart at a space, or at a gap as wide as one (some programs draw no spaces) */
function tokensOf(glyphs: Glyph[]): Token[] {
  const tokens: Token[] = []
  let isOpen = false
  for (const glyph of glyphs) {
    const last = tokens.at(-1)
    if (glyph.space) isOpen = false
    // (a bar line touches the chord beside it: `|Bb|`)
    else if (
      last &&
      isOpen &&
      BAR.test(glyph.ch) === BAR.test(last.text) &&
      glyph.x0 - last.x1 < 0.18 * glyph.size
    ) {
      last.text += glyph.ch
      last.glyphs.push(glyph)
      last.x1 = glyph.x1
    } else {
      tokens.push({ text: glyph.ch, glyphs: [glyph], x0: glyph.x0, x1: glyph.x1 })
      isOpen = true
    }
  }
  return tokens
}

/** The chords of a row that stand so close that they touch (`EmD`, `GD/F#G`), apart. Capitals alone (`DAD`) can be a word, so they are parted only beside a chord */
function parted(tokens: Token[]): Token[] {
  const isBeside = tokens.some(({ text }) => chordOf(text))
  const apart = tokens.map(token => {
    if (chordOf(token.text) || isPlayed(token.text) || /[()]/.test(token.text)) return [token]
    if (!isBeside && !/[#bm\d/]/.test(token.text)) return null
    const starts = token.glyphs.flatMap(({ ch }, i) =>
      i === 0 || (/[A-G]/.test(ch) && token.glyphs[i - 1]?.ch !== '/') ? [i] : []
    )
    const parts = starts.map((start, i): Token => {
      const glyphs = token.glyphs.slice(start, starts[i + 1])
      const [first, last] = [glyphs[0] as Glyph, glyphs.at(-1) as Glyph]
      return { text: glyphs.map(({ ch }) => ch).join(''), glyphs, x0: first.x0, x1: last.x1 }
    })
    return parts.every(({ text }) => chordOf(text)) ? parts : null
  })
  // (a row with anything else in it is words)
  return apart.every(parts => parts !== null) ? apart.flat() : tokens
}

function rowOf(unsorted: Glyph[]): Row {
  const glyphs = [...unsorted].sort((a, b) => a.x0 - b.x0)
  const drawn = glyphs.filter(glyph => !glyph.space)
  const tokens = parted(tokensOf(glyphs))
  return {
    y: Math.max(...drawn.map(glyph => glyph.y)),
    size: Math.max(...drawn.map(glyph => glyph.size)),
    isBold: drawn.every(glyph => /bold/i.test(glyph.font)),
    glyphs,
    tokens,
    text: tokens.map(token => token.text).join(' '),
  }
}

/** The characters of a page, or of a column of one, as rows from the top */
function rowsOf(glyphs: Glyph[]): Row[] {
  const rows: Glyph[][] = []
  for (const glyph of [...glyphs].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1)
    const first = row?.[0]
    if (row && first && glyph.y - first.y < 0.2 * Math.min(glyph.size, first.size)) row.push(glyph)
    else rows.push([glyph])
  }
  return rows.filter(row => row.some(glyph => !glyph.space)).map(rowOf)
}

const isPlayed = (text: string) => PLAYED.test(text)
/** A chord as it is written, or null: brackets round it are left, and a bass note in lower case (`D/f#`) is put right */
function chordOf(text: string): string | null {
  const chord = text
    .replace(/^\((.*)\)$/, '$1')
    .replace(/\/([a-g])(?=[#b]?$)/, (_, bass: string) => `/${bass.toUpperCase()}`)
  return CHORD.test(chord) && isChord(chord) ? chord : null
}

/** The name of a section a row is, or null */
function headingOf({ text, isBold }: Row): string | null {
  // (a name in capitals is written as SongSelect's ChordPro has it: `VERSE 1` is Verse 1)
  const cased = (name: string) =>
    name === name.toUpperCase()
      ? name.toLowerCase().replace(/(^|[\s\-/(])\p{L}/gu, letter => letter.toUpperCase())
      : name
  const name = titleOf(text) ?? titleOf(text.replace(/^\((.*)\)$/, '$1'))
  if (name) return cased(name)
  if (!isBold) return null
  const plain = text.replace(/\s*:$/, '').trim()
  // (alone, `B` and `C` are chords: a colon or a number says that they are names)
  if (plain !== text || !chordOf(plain)) {
    for (const [pattern, kind] of SHORT) {
      const number = pattern.exec(plain)?.[1]
      if (number !== undefined) return `${kind} ${number}`.trim()
    }
  }
  return plain !== text && /\p{L}/u.test(plain) ? cased(plain) : null
}

function kindOf(row: Row): Kind {
  if (headingOf(row)) return 'heading'
  const words = row.tokens.filter(({ text }) => !isPlayed(text))
  const chords = words.filter(({ text }) => chordOf(text))
  if (!words.length) return row.tokens.some(({ text }) => BAR.test(text)) ? 'chords' : 'words'
  const said = words.filter(token => !chords.includes(token) && !isAside(token, row))
  if (chords.length && !said.length) return 'chords'
  return chords.length > 1 && chords.length >= said.length ? 'mixed' : 'words'
}

/** Whether a word of a row is within brackets: a direction beside the chords ("(To Chorus)") */
function isAside(token: Token, { tokens }: Row): boolean {
  const before = tokens.slice(0, tokens.indexOf(token)).map(({ text }) => text)
  const count = (texts: string[], mark: string) => texts.join('').split(mark).length
  return count([...before, token.text], '(') > count(before, ')')
}

/** Where the columns of a page's rows start: one that has no rows across it, and at which several begin */
function columnAt(rows: Row[]): number | null {
  const starts = new Map<number, number>()
  const left = Math.min(...rows.map(({ tokens }) => (tokens[0] as Token).x0))
  for (const { tokens, size } of rows) {
    tokens.forEach((token, i) => {
      const before = tokens[i - 1]
      if (token.x0 - left < 12 * size) return
      if (before && token.x0 - before.x1 < 1.5 * size) return
      const at = Math.round(token.x0)
      starts.set(at, (starts.get(at) ?? 0) + 1)
    })
  }
  const clear = [...starts].filter(([at, count]) => {
    const near = count + (starts.get(at - 1) ?? 0) + (starts.get(at + 1) ?? 0)
    return (
      near >= 4 &&
      rows.every(({ tokens, size }) =>
        tokens.every(({ x0, x1 }) => x0 >= at - 1.5 || x1 <= at - 0.7 * size)
      )
    )
  })
  if (!clear.length) return null
  // (words begin at the first of them: those after it are chords that happen to be over each other)
  const at = Math.min(...clear.map(([x]) => x)) - 1.5
  // (a column has lines of its own: chords that stand over each other at the end of the lines are not one)
  const right = rows.filter(({ tokens }) => tokens.some(({ x0 }) => x0 >= at))
  const own = right.filter(row => {
    const part = rowOf(row.glyphs.filter(({ x0 }) => x0 >= at))
    return kindOf(part) !== 'chords'
  })
  return own.length >= 3 ? at : null
}

/** What is over the song on its first page: its title, who wrote it, and its key, tempo and time */
interface Head {
  title: string
  writers: string[]
  notes: string[]
  key: string | null
  ccli: string | null
  tempo: string | null
  time: string | null
  /** The rows it is in */
  rows: Set<Row>
}

function headOf(rows: Row[]): Head {
  const head: Head = {
    title: '',
    writers: [],
    notes: [],
    key: null,
    ccli: null,
    tempo: null,
    time: null,
    rows: new Set(),
  }
  const top = rows.slice(0, 12)
  for (const row of top) {
    const key = /\bKey\s*(?:of|[-:–])\s*([A-G][#b]?m?)\b/i.exec(row.text)
    if (!key) continue
    head.key = normaliseKey(key[1] as string)
    head.tempo = /\bTempo\s*[-:–]\s*(\d+)/i.exec(row.text)?.[1] ?? null
    head.time = /\bTime\s*[-:–]\s*(\d+\/\d+)/i.exec(row.text)?.[1] ?? null
    head.rows.add(row)
    break
  }
  const size = Math.max(...top.map(row => row.size))
  const body = [...rows].map(row => row.size).sort((a, b) => a - b)[rows.length >> 1] as number
  // (a page whose first line is no larger than the others has no title of its own)
  if (size < 1.15 * body) return head
  let last: Row | null = null
  for (const row of top) {
    if (head.rows.has(row)) {
      if (last && row.y > last.y) last = row
      continue
    }
    if (row.size === size && (!last || row.y - last.y < 1.6 * size)) {
      head.title = `${head.title} ${row.text}`.trim()
    } else if (!last) continue
    else if (row.y - last.y > 1.05 * size || kindOf(row) !== 'words') break
    else if (NUMBER.test(row.text) && !/licen[cs]e/i.test(row.text)) {
      // (OnSong has the number where the writers are, alone or after them)
      head.ccli = (NUMBER.exec(row.text) as RegExpExecArray)[1] as string
      const writers = row.text.replace(NUMBER, '').replace(/[\s,|]+$/, '')
      if (writers) head.writers.push(writers)
    } else if (/^\(/.test(row.text)) head.notes.push(row.text)
    else head.writers.push(row.text)
    head.rows.add(row)
    last = row
  }
  return head
}

/** A row of chords alone, spaced as they are played */
const playedLine = (row: Row): string =>
  row.tokens
    .map(({ text }) => {
      const chord = chordOf(text)
      return chord ? `[${chord}]` : BAR.test(text) ? `[${text}]` : text
    })
    .join(' ')

/** The words of a row, with the chords over them each before the character it stands over */
function sungLine(chords: Row, words: Row): string {
  const out: string[] = []
  const waiting = chords.tokens.filter(({ text }) => !isPlayed(text))
  const aside: string[] = []
  const place = (before: number) => {
    let placed = 0
    while (waiting[0] && waiting[0].x0 < before) {
      const { text } = waiting.shift() as Token
      const chord = chordOf(text)
      if (chord) {
        if (placed++) out.push(' ')
        out.push(`[${chord}]`)
      } else aside.push(text)
    }
    return placed
  }
  words.tokens.forEach((token, i) => {
    const first = token.glyphs[0] as Glyph
    const near = 0.25 * first.size
    // (chords played in the space before a word are not on it)
    if (i) {
      const between = waiting.filter(({ x0 }) => x0 < first.x0 - near)
      if (between.length) {
        out.push(' ')
        place(first.x0 - near)
      }
      out.push(' ')
    } else if (place(first.x0 - near)) out.push(' ')
    for (const glyph of token.glyphs) {
      const half = (glyph.x1 - glyph.x0) / 2
      place(glyph.x0 + Math.max(half, 0.1))
      out.push(glyph.ch)
    }
  })
  if (waiting.some(({ text }) => chordOf(text))) out.push(' ')
  place(Number.POSITIVE_INFINITY)
  return `${out.join('')}${aside.length ? ` ${aside.join(' ')}` : ''}`
}

/** The lines of the song in the rows of one column */
function linesOf(rows: Row[], unsure: string[]): string[] {
  const lines: string[] = []
  const pitch = pitchOf(rows)
  let last: Row | null = null
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] as Row
    const next = rows[i + 1]
    const kind = kindOf(row)
    // (a gap wider than the lines' own is a new stanza)
    if (last && row.y - last.y > 2.1 * row.size && kind !== 'heading' && lines.at(-1)) {
      if (kindOf(last) !== 'heading' && row.y - last.y > 1.5 * pitch) lines.push('')
    }
    last = row
    if (kind === 'heading') {
      if (lines.length && lines.at(-1)) lines.push('')
      lines.push(`{comment: ${headingOf(row)}}`)
    } else if (kind === 'chords') {
      const isOver = next && kindOf(next) === 'words' && next.y - row.y < 1.7 * row.size
      if (isOver && row.tokens.some(({ text }) => chordOf(text))) {
        if (next.text.includes(UNKNOWN)) unsure.push(next.text)
        lines.push(sungLine(row, next))
        last = next
        i++
      } else lines.push(playedLine(row))
    } else {
      if (kind === 'mixed') unsure.push(row.text)
      else if (row.text.includes(UNKNOWN)) unsure.push(row.text)
      lines.push(row.text)
    }
  }
  return lines
}

/** How far a line of a column is from the next, as most of them are */
function pitchOf(rows: Row[]): number {
  const gaps = rows
    .slice(1)
    .map((row, i) => row.y - (rows[i] as Row).y)
    .sort((a, b) => a - b)
  return gaps[gaps.length >> 1] ?? 0
}

/** The song in the pages of a PDF, or null where they have no chart: no chords over any words, or no text at all (a scan) */
export function readChartLayout(pages: Glyph[][]): LaidOutChart | null {
  const unsure: string[] = []
  const lines: string[] = []
  let head: Head | null = null
  let ccli: string | null = null
  let copyright = ''
  let chordRows = 0
  let songSelect = false
  for (const page of pages) {
    const glyphs = lowered(
      measured(page)
        .filter(({ font, ch }) => !STUCK_ON.test(font) && ch)
        .map(glyph => ({ ...glyph, ch: cleaned(glyph), space: glyph.space || !glyph.ch.trim() }))
    )
    const rows = rowsOf(glyphs)
    if (!rows.length) continue
    head ??= headOf(rows)
    songSelect ||= rows.some(({ text }) => OF_SONGSELECT.test(text))
    const { title, rows: over } = head
    const footer = rows.findIndex(
      row => !over.has(row) && NUMBER.test(row.text) && !/licen[cs]e/i.test(row.text)
    )
    const song: Row[] = []
    rows.forEach((row, i) => {
      if (over.has(row)) return
      if (footer >= 0 && i >= footer) {
        ccli ??= (NUMBER.exec(row.text) as RegExpExecArray)[1] as string
        if (COPYRIGHT.test(row.text)) copyright ||= row.text.replace(COPYRIGHT, '').trim()
        return
      }
      if (COPYRIGHT.test(row.text)) copyright ||= row.text.replace(COPYRIGHT, '').trim()
      else if (!AROUND.test(row.text) && row.text !== title) song.push(row)
    })
    if (!song.length) continue
    const at = columnAt(song)
    const inSong = song.flatMap(({ glyphs }) => glyphs)
    const columns =
      at === null
        ? [song]
        : [rowsOf(inSong.filter(({ x0 }) => x0 < at)), rowsOf(inSong.filter(({ x0 }) => x0 >= at))]
    for (const column of columns) {
      chordRows += column.filter(row => kindOf(row) === 'chords').length
      if (lines.at(-1) && column[0] && kindOf(column[0]) === 'heading') lines.push('')
      lines.push(...linesOf(column, unsure))
    }
  }
  if (!head || !chordRows) return null
  ccli ??= head.ccli
  const about: [string, string | null][] = [
    ['title', head.title],
    ['artist', head.writers.join(', ').replace(/\s*\|\s*/g, ', ')],
    ['subtitle', head.notes.join(' ')],
    ['key', head.key],
    ['time', head.time],
    ['tempo', head.tempo],
    ['ccli', ccli],
    ['copyright', copyright],
  ]
  const directives = about.flatMap(([name, value]) => (value ? [`{${name}: ${value}}`] : []))
  return {
    chordpro: `${[...directives, '', ...lines].join('\n').trim()}\n`,
    title: head.title,
    key: head.key,
    ccli,
    songSelect,
    unsure,
  }
}
