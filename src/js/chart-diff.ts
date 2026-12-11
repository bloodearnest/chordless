/**
 * How a chart differs from the chart made from its lead sheet (`docs/DERIVED_CHARTS.md`, "The
 * detector"), section by section. Two results for each section:
 *
 * - **differences** decide which views are safe: words the other chart lacks (about five in a row), and a
 *   chord that clashes with the other's over the same words;
 * - **variations** are told to the leader and change nothing: a whole section only one has, another
 *   language, a chord of another quality or bass, a chord only one has.
 *
 * Order, repeats and where a section starts do not count: bands rearrange a song. A section's words are looked
 * for anywhere in the other chart, and a chord beside the same words.
 */

import { ChordProParser } from './parser.ts'
import { chordKey } from './section-bars.ts'
import { noteToSemitone } from './transpose.ts'

/** The item at an index that is known to be there (the lint rule forbids `!`; an index out of range is a bug here) */
function item<T>(items: ArrayLike<T>, i: number): T {
  return items[i] as T
}

/** The version of these rules: a result kept with a chart says which made it, and is made again by a later one (docs/DERIVED_CHARTS.md) */
export const DETECTOR_VERSION = 2

/** A word of a section with the chords that begin on it (as `chordKey`s, and as written) */
interface Word {
  w: string
  chords: string[]
  raw: string[]
}

export interface ChartPart {
  label: string
  words: Word[]
}

export type DifferenceKind = 'words-missing' | 'chord-clash'
export type VariationKind =
  | 'section-only-here'
  | 'other-language'
  | 'chord-quality'
  | 'chord-extra'
  | 'chord-missing'

export interface Difference {
  kind: DifferenceKind
  /** The words missing, or the chord and what the other chart has there */
  detail: string
}

export interface Variation {
  kind: VariationKind
  detail: string
}

/** What a chart's section has, against the other chart */
export interface SectionComparison {
  label: string
  differences: Difference[]
  variations: Variation[]
}

export interface ChartComparison {
  /** The sections of the first chart (the chart as imported) */
  chart: SectionComparison[]
  /** The sections of the second (the chart made from the sheet) */
  sheet: SectionComparison[]
}

/** The letters of a word: no spaces, hyphens, apostrophes or punctuation */
const letterOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Joined contractions: "there is" and "there's" read the same, once the spaces and apostrophes are gone */
const CONTRACTIONS: [RegExp, string][] = [
  [/thereis/g, 'theres'],
  [/iam/g, 'im'],
  [/itis/g, 'its'],
  [/youare/g, 'youre'],
  [/weare/g, 'were'],
  [/theyare/g, 'theyre'],
  [/thatis/g, 'thats'],
  [/whatis/g, 'whats'],
  [/donot/g, 'dont'],
  [/willnot/g, 'wont'],
  [/didnot/g, 'didnt'],
  [/doesnot/g, 'doesnt'],
  [/cannot/g, 'cant'],
  [/letus/g, 'lets'],
  [/heis/g, 'hes'],
  [/sheis/g, 'shes'],
  [/wewill/g, 'well'],
  [/iwill/g, 'ill'],
  [/youwill/g, 'youll'],
  [/ihave/g, 'ive'],
  [/youhave/g, 'youve'],
  [/ever/g, 'er'],
  [/evry/g, 'ery'],
]

/** The letters of some words, joined, with the contractions made: what is compared */
export function lettersOf(text: string): string {
  return CONTRACTIONS.reduce((t, [re, to]) => t.replace(re, to), letterOf(text))
}

/** How many letters are compared at once: a window that is in the other chart is a place the words agree */
const WINDOW = 8
/** The run of words, as letters, that a section must lack before it is a difference (about five words) */
const MISSING_RUN = 25

const windowsOf = (t: string): Set<string> => {
  const out = new Set<string>()
  for (let i = 0; i + WINDOW <= t.length; i++) out.add(t.slice(i, i + WINDOW))
  return out
}

/** The words that are on a chart's lines, without the bracketed cues and the alternate-lyric lines */
export function partsOf(chordpro: string, shift = 0): ChartPart[] {
  const chart = new ChordProParser().parse(chordpro)
  const out: ChartPart[] = []
  for (const section of chart.sections) {
    const words: Word[] = []
    let carry: Word = { w: '', chords: [], raw: [] }
    for (const line of section.lines) {
      if (/alt(ernate|\.)?\s*lyrics/i.test(line.segments.map(g => g.lyrics).join(''))) continue
      let text = ''
      const at: { off: number; chord: string }[] = []
      for (const seg of line.segments) {
        if (seg.chord && seg.chord !== '|' && seg.chord !== '.')
          at.push({ off: text.length, chord: seg.chord })
        text += seg.lyrics
      }
      // (a "-" between two pieces joins them into one word)
      const pieces = [...text.matchAll(/\S+/g)].map(m => ({ w: m[0], off: m.index }))
      const joined: { w: string; end: number }[] = []
      pieces.forEach((p, i) => {
        if (p.w === '-') return
        const last = joined[joined.length - 1]
        if (pieces[i - 1]?.w === '-' && last) {
          last.w += p.w
          last.end = p.off + p.w.length
        } else joined.push({ w: p.w, end: p.off + p.w.length })
      })
      let inParen = false
      const real: { w: string; end: number }[] = []
      for (const k of joined) {
        const open = k.w.includes('(')
        const close = k.w.includes(')')
        const cue = inParen || open
        if (open && !close) inParen = true
        if (close) inParen = false
        const w = letterOf(k.w)
        if (w && !cue) real.push({ w, end: k.end })
      }
      const recs: Word[] = real.map(k => ({ w: k.w, chords: [], raw: [] }))
      for (const c of at) {
        const key = chordKey(c.chord, shift)
        if (!key) continue
        const ix = real.findIndex(k => k.end > c.off)
        const to = ix >= 0 ? item(recs, ix) : carry
        to.chords.push(key)
        to.raw.push(c.chord)
      }
      // (a chord after the last word of a line is the first word of the next's)
      const first = recs[0]
      if (first && carry.chords.length) {
        first.chords.unshift(...carry.chords)
        first.raw.unshift(...carry.raw)
        carry = { w: '', chords: [], raw: [] }
      }
      words.push(...recs)
    }
    if (words.length >= 3) out.push({ label: section.label ?? '', words })
  }
  return out
}

const lettersOfPart = (p: ChartPart) => lettersOf(p.words.map(w => w.w).join(''))

/** The longest run of a section's words that no window of is in the other chart's letters, and how much of the section is found */
function missing(
  part: ChartPart,
  others: Set<string>
): { run: string; found: number; gap: number } {
  const t = lettersOfPart(part)
  if (t.length < WINDOW) return { run: '', found: 1, gap: 0 }
  const owner: number[] = []
  part.words.forEach((w, i) => {
    for (let k = 0; k < w.w.length; k++) owner.push(i)
  })
  const bad: boolean[] = part.words.map(() => false)
  let hit = 0
  let total = 0
  let run = 0
  let gap = 0
  for (let i = 0; i + WINDOW <= t.length; i++) {
    total++
    if (others.has(t.slice(i, i + WINDOW))) {
      hit++
      run = 0
      continue
    }
    run++
    gap = Math.max(gap, run)
    for (let k = i; k < i + WINDOW; k++) bad[owner[k] as number] = true
  }
  let best: [number, number] = [0, 0]
  let start = -1
  for (let i = 0; i <= bad.length; i++) {
    if (bad[i]) {
      if (start < 0) start = i
    } else if (start >= 0) {
      if (i - start > best[1] - best[0]) best = [start, i]
      start = -1
    }
  }
  return {
    run: part.words
      .slice(best[0], best[1])
      .map(w => w.w)
      .join(' '),
    found: hit / total,
    gap: gap ? gap + WINDOW - 1 : 0,
  }
}

/** Words common in English (to tell a section in another language: its words are mostly not these) */
const COMMON = new Set(
  'the and of to a in is you i we he my your our his me us for with that this be are on all as it by from have not but or so who was will can how what when there their they them him her she its let up out no yes one more than into who his'.split(
    ' '
  )
)

function seemsEnglish(part: ChartPart): boolean {
  const known = part.words.filter(w => COMMON.has(w.w)).length
  return known / part.words.length >= 0.2
}

/** A chord's root and whether it is minor, for what `chordKey` gives ("9:m7/4" -> "9m") */
const rootOf = (key: string): string => {
  const [root = '', quality = ''] = key.split(/[:/]/)
  return root + (/^m(?!aj)/.test(quality) ? 'm' : '')
}

/** A root and the relative major or minor of it: a chord of either is not a clash with the other */
const relatives = (root: string): string[] => {
  const n = Number.parseInt(root, 10)
  return [root, root.endsWith('m') ? String((n + 3) % 12) : `${(n + 9) % 12}m`]
}

const pairKey = (a: Word, b: Word) => `${a.w} ${b.w}`

/** Every pair of words of a chart with the roots of the chords on it (`here`) and within a few words of it (`near`) */
function rootIndex(parts: ChartPart[]) {
  const index = new Map<string, { here: Set<string>; near: Set<string> }>()
  for (const part of parts) {
    part.words.slice(1).forEach((next, i) => {
      const word = part.words[i] as Word
      const k = pairKey(word, next)
      const e = index.get(k) ?? { here: new Set<string>(), near: new Set<string>() }
      for (let q = i - 8; q <= i + 9; q++)
        for (const c of part.words[q]?.chords ?? []) {
          e.near.add(rootOf(c))
          if (q >= i && q <= i + 1) e.here.add(rootOf(c))
        }
      index.set(k, e)
    })
  }
  return index
}

/** The chords of a section that clash with the other chart over the same words */
function clashes(part: ChartPart, others: ReturnType<typeof rootIndex>): string[] {
  const out: string[] = []
  part.words.forEach((w, i) => {
    const next = part.words[i + 1]
    if (!w.chords.length || !next) return
    const e = others.get(pairKey(w, next))
    // (where the other chart has no chord, there is nothing to clash with)
    if (!e?.here.size) return
    // (a chord of this word that is the other's, or its relative, makes the rest extra chords)
    if (w.chords.some(c => relatives(rootOf(c)).some(x => e.here.has(x)))) return
    w.chords.forEach((c, k) => {
      const raw = item(w.raw, k)
      if (/n\.?c/i.test(raw) || raw.startsWith('(')) return
      if (relatives(rootOf(c)).some(x => e.near.has(x))) return
      out.push(`${raw} (the other has: ${[...e.here].join(' ')})`)
    })
  })
  return out
}

const chordRun = (words: Word[]): string[] => {
  const out: string[] = []
  for (const w of words) for (const c of w.chords) if (out[out.length - 1] !== c) out.push(c)
  return out
}

/** How the chords of two runs differ where they are not clashes: a quality or bass, and chords one has that the other has not */
function chordVariations(a: string[], b: string[]): Variation[] {
  const root = (k: string) => rootOf(k)
  const d = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      item(d, i)[j] =
        root(a[i] as string) === root(b[j] as string)
          ? (item(d, i + 1)[j + 1] as number) + 1
          : Math.max(item(d, i + 1)[j] as number, item(d, i)[j + 1] as number)
  const out: Variation[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    const x = a[i] as string
    const y = b[j] as string
    if (root(x) === root(y)) {
      if (x !== y) out.push({ kind: 'chord-quality', detail: `${x} / ${y}` })
      i++
      j++
    } else if ((item(d, i + 1)[j] as number) >= (item(d, i)[j + 1] as number)) {
      out.push({ kind: 'chord-extra', detail: x })
      i++
    } else {
      out.push({ kind: 'chord-missing', detail: y })
      j++
    }
  }
  for (; i < a.length; i++) out.push({ kind: 'chord-extra', detail: a[i] as string })
  for (; j < b.length; j++) out.push({ kind: 'chord-missing', detail: b[j] as string })
  return out
}

/**
 * How many times one chord stands in for another, between the same two matched chords (a relative counts as the same): a run of
 * one or two unmatched chords on each side. A clash needs one: a chord with no partner is an extra chord, not a substitute.
 */
function swaps(a: string[], b: string[]): number {
  const same = (x: string, y: string) =>
    relatives(rootOf(x)).some(r => relatives(rootOf(y)).includes(r))
  const d = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      item(d, i)[j] = same(a[i] as string, b[j] as string)
        ? (item(d, i + 1)[j + 1] as number) + 1
        : Math.max(item(d, i + 1)[j] as number, item(d, i)[j + 1] as number)
  let count = 0
  let i = 0
  let j = 0
  let ga = 0
  let gb = 0
  const flush = () => {
    if (ga === gb && ga <= 2) count += ga
    ga = 0
    gb = 0
  }
  while (i < a.length && j < b.length) {
    if (same(a[i] as string, b[j] as string)) {
      flush()
      i++
      j++
    } else if ((item(d, i + 1)[j] as number) >= (item(d, i)[j + 1] as number)) {
      ga++
      i++
    } else {
      gb++
      j++
    }
  }
  ga += a.length - i
  gb += b.length - j
  flush()
  return count
}

/** Where a section's word pairs are in some words, in order: the first and last place, and how many of its pairs were found */
function spanIn(part: ChartPart, words: Word[]): { lo: number; hi: number; found: number } | null {
  const at = new Map<string, number[]>()
  words.slice(1).forEach((x, i) => {
    const k = pairKey(words[i] as Word, x)
    at.set(k, [...(at.get(k) ?? []), i])
  })
  let last = -1
  let lo = Number.POSITIVE_INFINITY
  let hi = -1
  let found = 0
  part.words.slice(1).forEach((x, i) => {
    const places = at.get(pairKey(part.words[i] as Word, x))
    if (!places) return
    found++
    const next = places.find(p => p > last) ?? (places[places.length - 1] as number)
    last = next
    lo = Math.min(lo, next)
    hi = Math.max(hi, next + 1)
  })
  return hi < 0 ? null : { lo, hi, found }
}

/** How many words before and after the words found are taken with them: a chord a little early or late is the same chord */
const BEFORE = 2
const AFTER = 3

/**
 * The words of the other chart that are about this one (for its chord run), for a section whose words are in it. Never the
 * words of a section next to them: its chords are not this section's. Where a section of the other chart has all of them, the
 * region is in that section, and where several do (a chorus sung twice), the one whose chords are nearest: a repeat is
 * matched with itself. Otherwise the words are across sections, and the region is from the first of them to the last.
 */
function regionOf(part: ChartPart, others: ChartPart[]): Word[] {
  const flat = others.flatMap(o => o.words)
  const whole = spanIn(part, flat)
  if (!whole) return []
  const here = chordRun(part.words)
  let best: Word[] | null = null
  let fewest = Number.POSITIVE_INFINITY
  for (const other of others) {
    const span = spanIn(part, other.words)
    if (!span || span.found < whole.found) continue
    const region = other.words.slice(Math.max(0, span.lo - BEFORE), span.hi + AFTER)
    const count = chordVariations(here, chordRun(region)).length
    if (count < fewest) {
      best = region
      fewest = count
    }
  }
  if (best) return best
  // (the sections the words begin and end in, as places in `flat`)
  let start = 0
  let end = flat.length
  let offset = 0
  for (const other of others) {
    const next = offset + other.words.length
    if (whole.lo >= offset && whole.lo < next) start = offset
    if (whole.hi >= offset && whole.hi < next) end = next
    offset = next
  }
  return flat.slice(Math.max(start, whole.lo - BEFORE), Math.min(end, whole.hi + AFTER))
}

/** Sections whose words are only the singing of a part that is not in the words: ad-libs, and the like */
const NOT_WORDS = /interlude|instrumental|tag|turnaround|outro|vamp|ad.?lib|intro|solo/i

function compareSide(
  parts: ChartPart[],
  others: ChartPart[],
  alsoThere: string
): SectionComparison[] {
  const windows = new Set<string>()
  for (const o of others) for (const x of windowsOf(lettersOfPart(o))) windows.add(x)
  const withExtra = new Set(windows)
  for (const x of windowsOf(alsoThere)) withExtra.add(x)
  const roots = rootIndex(others)
  return parts.map(part => {
    const differences: Difference[] = []
    const variations: Variation[] = []
    const found = missing(part, withExtra)
    // (a section the other chart has no sign of: information, and it says when it is another language)
    const wholly = found.found < 0.25 && found.gap >= MISSING_RUN
    if (wholly) {
      variations.push({ kind: 'section-only-here', detail: part.label })
      if (!seemsEnglish(part)) variations.push({ kind: 'other-language', detail: part.label })
      return { label: part.label, differences, variations }
    }
    if (found.gap >= MISSING_RUN && !NOT_WORDS.test(part.label))
      differences.push({ kind: 'words-missing', detail: missing(part, withExtra).run })
    else {
      const region = regionOf(part, others)
      const here = chordRun(part.words)
      const there = chordRun(region)
      const clash = clashes(part, roots)
      const vars = chordVariations(here, there)
      if (clash.length && swaps(here, there) > 0)
        for (const detail of clash) differences.push({ kind: 'chord-clash', detail })
      else if (region.length) variations.push(...vars)
    }
    return { label: part.label, differences, variations }
  })
}

/** The key of a ChordPro text, as a semitone, from `{key:}` (-1 if it has none) */
export function keyOf(chordpro: string): number {
  const m = /\{key:\s*([A-G][#b]?)/.exec(chordpro)
  return m ? noteToSemitone(m[1] as string) : -1
}

/**
 * Compare a chart with the chart made from the sheet. `shift` moves the sheet's chords into the chart's key (semitones);
 * `alsoOnSheet` is the letters of anything else the sheet carries (a verse in its small type), which counts as present.
 */
export function compareCharts(
  chart: string,
  sheet: string,
  options: { shift?: number; alsoOnSheet?: string } = {}
): ChartComparison {
  const a = partsOf(chart)
  const b = partsOf(sheet, options.shift ?? 0)
  return {
    chart: compareSide(a, b, options.alsoOnSheet ?? ''),
    sheet: compareSide(b, a, ''),
  }
}
