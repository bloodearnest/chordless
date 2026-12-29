/**
 * What the name of a section says, as a chart labels it ("Chorus 1b") or a lead sheet boxes it ("CHORUS 1 & 2"): its kind, number and
 * variant, and the sections it names where that is more than one. Pure, and with nothing else in it, so that the library can name the
 * parts of a song without the code that reads a chart or a sheet.
 */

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

/** Kinds of section that end a song: sung once, after the last verse of a hymn */
export const CLOSING: ReadonlySet<string> = new Set<SectionKind>(['ending', 'outro', 'tag', 'coda'])

/** Kinds of section with nothing to sing: words over one are a singer's own on the recording a lead sheet was written from */
export const INSTRUMENTAL: ReadonlySet<string> = new Set<SectionKind>([
  'intro',
  'instrumental',
  'interlude',
  'turnaround',
  'riff',
])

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

/** Whether a name is a kind's whole name (`Pre Chorus`, `REFRAIN`), not one cut short, nor any other word */
const isKindName = (name: string): boolean =>
  KINDS.some(([pattern]) => pattern.test(name.toLowerCase().replace(/\s+/g, ' ')))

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

/**
 * The label a line of text is, where it is the name of a section and nothing more: `Verse 1`, `CHORUS:`, `[Bridge 2]`, `Chorus x2`
 * ("Chorus (x2)"), `Intro / Turnaround`. Null for any other line. For a chart whose sections were typed as words (`mark-sections.ts`), so
 * it is strict: a name cut short, or a note after a dash, could as well be sung
 */
export function titleOf(line: string): string | null {
  const plain = line
    .trim()
    .replace(/\s*:$/, '')
    .replace(/^\[([^[\]]*)\]$/, '$1')
    .replace(/\s*:$/, '')
    .trim()
  const times = /^(.*\S)\s+[x×]\s?(\d+)$/i.exec(plain)
  const text = times ? `${times[1]} (x${times[2]})` : plain
  const { parts, time } = parseLabel(text)
  if (!parts.length || !parts.every(({ name }) => isKindName(name))) return null
  return /\s-\s/.test(text) && !time ? null : text
}

/** A sheet's box name read as a label: ranges (`1 - 4`) and lists (`1, 2 & 3`) are each of their numbers */
export function boxLabel(name: string) {
  const listed = name
    // (not `Chorus 1 - 4/4`: a time)
    .replace(/(\d+)\s*-\s*(\d+)(?![\d/])/g, (whole, from: string, to: string) => {
      const [a, b] = [Number(from), Number(to)]
      return b > a && b - a < 12
        ? Array.from({ length: b - a + 1 }, (_, i) => a + i).join(' & ')
        : whole
    })
    .replace(/\s*,\s*/g, ' & ')
  return parseLabel(listed)
}

/** A part of a label as a name of its own: "CHORUS 2" of "CHORUS 1 & 2" */
export function partName({ name, number, variant }: LabelPart): string {
  if (number === null) return variant ? `${name} ${variant.toUpperCase()}` : name
  return `${name} ${number}${variant ?? ''}`
}

/**
 * What the parts of a box of a lead sheet are called, one for each row of words under it: its own name for one; the sections it names
 * for as many ("VERSE 2 & 3": "VERSE 2", "VERSE 3"); a number each for a name with none ("VERSE": "VERSE 1", "VERSE 2"); and else its
 * name with which row it is after it, as a note, for it is that section again with other words ("VERSE 2 (1)", "VERSE 2 (2)")
 */
export function rowNames(name: string, rows: number): string[] {
  if (rows <= 1) return [name]
  const { parts } = boxLabel(name)
  if (parts.length === rows) return parts.map(partName)
  const [only] = parts
  const plain = parts.length === 1 && only?.number === null && only.variant === null
  return Array.from({ length: rows }, (_, i) =>
    plain ? `${name} ${i + 1}` : `${name} (${i + 1})`.trim()
  )
}
