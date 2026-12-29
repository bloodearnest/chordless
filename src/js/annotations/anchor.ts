/**
 * Where an annotation sits on a chart, and finding that place again (docs/ANNOTATIONS.md).
 *
 * A chart is fixed in place, and the fix reaches every device by sync (with no record of what it was
 * before), so an annotation finds its place again from what it keeps plus the chart as it is. An
 * anchor names a section by label and a line by its words, and keeps a snapshot of the
 * line, the lines either side and the section's first line. Found again, by how alike the lines are,
 * its stored anchor is rebuilt from the chart as it now is ("healed"), so the next edit starts from
 * here and a run of small edits does not wear the match away. One that cannot be placed is orphaned
 * (never dropped), and a guess that is not sure leaves what is stored alone, so undoing the edit
 * finds it again.
 */
import type { AnnotationAnchor, ChartAnnotation, ChartSection } from '../data-types.ts'
import { normalLyrics } from '../utils/lyric-words.ts'

/** How many characters of lyrics either side of a spot an anchor remembers */
const CONTEXT = 12
/** How much of a line, of a line beside it, and of a section's first line a snapshot keeps */
const LINE_CAP = 120
const NEIGHBOUR_CAP = 60
const HEAD_CAP = 60
/** How alike two lines must be (0 to 1) to be the same line, reworded; and to count as a neighbour that is the same */
const SAME_LINE = 0.6
const SAME_NEIGHBOUR = 0.8
/** How alike two sections' first lines must be for one to be the other, renamed */
const SAME_SECTION = 0.7

/** The lyrics of a line as one string, chords left out */
export function lineLyrics(section: ChartSection, line: number): string {
  return section.lines[line]?.segments.map(s => s.lyrics).join('') ?? ''
}

/** How alike two lines are: 1 if they say the same, falling as more has to be changed to make one the other */
export function similarity(a: string, b: string): number {
  const x = normalLyrics(a)
  const y = normalLyrics(b)
  if (x === y) return 1
  if (!x || !y) return 0
  let previous = Array.from({ length: y.length + 1 }, (_, i) => i)
  for (let i = 1; i <= x.length; i++) {
    const row = [i]
    for (let j = 1; j <= y.length; j++) {
      row[j] = Math.min(
        (previous[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (previous[j - 1] as number) + (x[i - 1] === y[j - 1] ? 0 : 1)
      )
    }
    previous = row
  }
  return 1 - (previous[y.length] as number) / Math.max(x.length, y.length)
}

/** A line of a section's lyrics, '' beyond its ends */
const lineAt = (section: ChartSection, line: number) => lineLyrics(section, line)

/** The first line of a section that says anything */
function sectionHead(section: ChartSection): string {
  for (let i = 0; i < section.lines.length; i++) {
    const text = lineLyrics(section, i)
    if (normalLyrics(text)) return text.slice(0, HEAD_CAP)
  }
  return ''
}

/** Which of the lines of a section that say the same this is, from 0 */
function occurrence(section: ChartSection, line: number): number {
  const key = normalLyrics(lineLyrics(section, line))
  let seen = 0
  for (let i = 0; i < line; i++) if (normalLyrics(lineLyrics(section, i)) === key) seen++
  return seen
}

function nthOfLabel(sections: ChartSection[], index: number): number {
  const label = (sections[index] as ChartSection).label
  let nth = 0
  for (let i = 0; i < index; i++) if ((sections[i] as ChartSection).label === label) nth++
  return nth
}

const exactly = (label: string | null) => label
/** A lead sheet's names are in capitals where the chart's are not: another version of the song has "TURNAROUND" for "Turnaround" */
const anyCase = (label: string | null) => label?.toLowerCase() ?? null

function findSection(
  sections: ChartSection[],
  label: string | null,
  nth: number,
  as = exactly
): number {
  let seen = 0
  for (let i = 0; i < sections.length; i++) {
    if (as((sections[i] as ChartSection).label) !== as(label)) continue
    if (seen === nth) return i
    seen++
  }
  return -1
}

/** The anchor for a section's title */
export function sectionAnchor(sections: ChartSection[], section: number): AnnotationAnchor {
  const here = sections[section] as ChartSection
  return {
    kind: 'section',
    label: here.label,
    nth: nthOfLabel(sections, section),
    sectionHead: sectionHead(here),
  }
}

/** The anchor for a line. (`offset`: where in it the word is of one that was made on a word, which it keeps) */
export function lineAnchor(
  sections: ChartSection[],
  section: number,
  line: number,
  offset = 0
): AnnotationAnchor {
  const here = sections[section] as ChartSection
  const text = lineLyrics(here, line)
  const at = Math.max(0, Math.min(offset, text.length))
  return {
    kind: 'text',
    label: here.label,
    nth: nthOfLabel(sections, section),
    line,
    offset: at,
    before: text.slice(Math.max(0, at - CONTEXT), at),
    after: text.slice(at, at + CONTEXT),
    lineText: text.slice(0, LINE_CAP),
    prevLine: lineAt(here, line - 1).slice(0, NEIGHBOUR_CAP),
    nextLine: lineAt(here, line + 1).slice(0, NEIGHBOUR_CAP),
    occ: occurrence(here, line),
    sectionHead: sectionHead(here),
  }
}

/** The anchor for a bar of a section, counted from the first of its part of the lead sheet */
export function barAnchor(
  sections: ChartSection[],
  section: number,
  bar: number
): AnnotationAnchor {
  const here = sections[section] as ChartSection
  return {
    kind: 'bar',
    label: here.label,
    nth: nthOfLabel(sections, section),
    bar,
    sectionHead: sectionHead(here),
  }
}

/** Where an annotation has been placed on the chart as it is now */
export type Placement =
  | { place: 'song' }
  | { place: 'section'; section: number }
  | { place: 'line'; section: number; line: number }
  | { place: 'bar'; section: number; bar: number }
  /** Its place is gone from the chart: shown with the song's annotations, marked */
  | { place: 'orphan' }

/** A placement, and whether it was found for sure (a guess at the section, or none, is not) */
export type Resolved = Placement & { sure: boolean }

type TextAnchor = Extract<AnnotationAnchor, { kind: 'text' }>

/**
 * How much a line that was split, or joined to another, is still the line it was: one of them
 * contained in the other, scored by how much of the longer the shorter is (0 if it is not, or is
 * too short to mean anything)
 */
function contained(a: string, b: string): number {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  if (short.length < 8 || !long.includes(short)) return 0
  return 0.65 + 0.3 * (short.length / long.length)
}

/** The line most like the one an anchor was made on, with the section it is in */
function bestLine(sections: ChartSection[], anchor: TextAnchor, own: number) {
  const memo = new Map<string, number>()
  const alike = (a: string, b: string) => {
    const key = `${a}\u0000${b}`
    let value = memo.get(key)
    if (value === undefined) {
      value = similarity(a, b)
      memo.set(key, value)
    }
    return value
  }
  const wanted = anchor.lineText as string
  const wantedNormal = normalLyrics(wanted)
  let best: { section: number; line: number; score: number } | null = null
  for (const [si, section] of sections.entries()) {
    // (a line of chords alone is like any other of them: one of another section is not it)
    if (!wantedNormal && si !== own) continue
    for (let li = 0; li < section.lines.length; li++) {
      const text = lineLyrics(section, li)
      const sim = Math.max(
        alike(wanted, text.slice(0, LINE_CAP)),
        contained(wantedNormal, normalLyrics(text.slice(0, LINE_CAP)))
      )
      if (sim < SAME_LINE) continue
      let score = sim
      if (si === own) score += 0.1
      // The lines beside it tell apart lines that are repeated (a chorus says its line again)
      const before = lineAt(section, li - 1).slice(0, NEIGHBOUR_CAP)
      const after = lineAt(section, li + 1).slice(0, NEIGHBOUR_CAP)
      if (alike(anchor.prevLine ?? '', before) >= SAME_NEIGHBOUR) score += 0.1
      if (alike(anchor.nextLine ?? '', after) >= SAME_NEIGHBOUR) score += 0.1
      if (sim === 1 && anchor.occ === occurrence(section, li)) score += 0.05
      // Nearest where it was, when all else is equal
      score -= 0.001 * Math.abs(li - anchor.line) + (si === own ? 0 : 0.001 * Math.abs(si - own))
      if (!best || score > best.score) best = { section: si, line: li, score }
    }
  }
  return best
}

/** The section a title (or a spot's section) is on, if it is there: by label, else by its first line */
function sectionFor(
  sections: ChartSection[],
  anchor: { label: string | null; nth: number; sectionHead?: string }
): { index: number; sure: boolean } | null {
  const named = findSection(sections, anchor.label, anchor.nth)
  if (named >= 0) return { index: named, sure: true }
  // Renamed or renumbered: the section whose first line is the same
  if (anchor.sectionHead) {
    let best = -1
    let score = SAME_SECTION
    sections.forEach((section, i) => {
      const sim = similarity(anchor.sectionHead as string, sectionHead(section))
      if (sim >= score) {
        best = i
        score = sim
      }
    })
    if (best >= 0) return { index: best, sure: true }
  }
  // (after its first line, which tells sections of one name apart where another version has more of them)
  const inCapitals = findSection(sections, anchor.label, anchor.nth, anyCase)
  if (inCapitals >= 0) return { index: inCapitals, sure: true }
  // The same name, another one of them (one was taken away)
  const same = sections
    .map((section, i) => ({ section, i }))
    .filter(({ section }) => anyCase(section.label) === anyCase(anchor.label))
  const near = same.sort((a, b) => Math.abs(a.i - anchor.nth) - Math.abs(b.i - anchor.nth))[0]
  return near ? { index: near.i, sure: false } : null
}

export function resolveAnchor(sections: ChartSection[], anchor: AnnotationAnchor): Resolved {
  if (anchor.kind === 'song') return { place: 'song', sure: true }
  if (anchor.kind === 'section' || anchor.kind === 'bar') {
    const found = sectionFor(sections, anchor)
    if (!found) return { place: 'orphan', sure: false }
    const { index: section, sure } = found
    // (whether the sheet that is there now has the bar is for whoever draws it to see)
    return anchor.kind === 'bar'
      ? { place: 'bar', section, bar: anchor.bar, sure }
      : { place: 'section', section, sure }
  }
  // (of a kind a newer version made: its text is shown with the song's, and what is kept is left alone)
  if (anchor.kind !== 'text') return { place: 'orphan', sure: false }

  const own = sectionFor(sections, anchor)
  const ownIndex = own?.index ?? -1

  if (anchor.lineText === undefined) {
    // Made before lines were kept: the text either side of the spot, in its section, then anywhere
    const around = anchor.before + anchor.after
    const order = sections
      .map((_, i) => i)
      .sort((a, b) => (a === ownIndex ? -1 : b === ownIndex ? 1 : a - b))
    for (const si of around ? order : []) {
      const section = sections[si] as ChartSection
      const lines = section.lines
        .map((_, i) => i)
        .sort((a, b) => Math.abs(a - anchor.line) - Math.abs(b - anchor.line))
      const line = lines.find(li => lineLyrics(section, li).includes(around))
      if (line !== undefined) return { place: 'line', section: si, line, sure: true }
    }
  } else {
    const found = bestLine(sections, anchor, ownIndex)
    if (found) return { place: 'line', section: found.section, line: found.line, sure: true }
  }
  // Its line is gone: on its section if that is there, which is a guess that leaves what is stored alone
  return own
    ? { place: 'section', section: own.index, sure: false }
    : { place: 'orphan', sure: false }
}

export interface PlacedAnnotation {
  annotation: ChartAnnotation
  placement: Placement
  /** Where it is stored, if that is not where it is now: the anchor to keep instead (see healedAnchor) */
  healed?: AnnotationAnchor
}

/** Anchors are equal when every field is, whatever the order they were written in */
function sameAnchor(a: AnnotationAnchor, b: AnnotationAnchor): boolean {
  const flat = (anchor: AnnotationAnchor) =>
    JSON.stringify(Object.entries(anchor).sort(([x], [y]) => (x < y ? -1 : 1)))
  return flat(a) === flat(b)
}

/**
 * The anchor to keep for an annotation found for sure: rebuilt from the chart as it is now, if
 * that differs from what is kept (it moved, or the line changed, or what is kept is from before
 * snapshots). Nothing for one that was not found for sure.
 */
export function healedAnchor(
  sections: ChartSection[],
  anchor: AnnotationAnchor,
  resolved: Resolved
): AnnotationAnchor | undefined {
  if (!resolved.sure) return undefined
  let rebuilt: AnnotationAnchor
  if (resolved.place === 'line') {
    const { section, line } = resolved
    // (one made on a word keeps it as long as the line says the same)
    const { offset, lineText } = anchor as TextAnchor
    const text = lineLyrics(sections[section] as ChartSection, line)
    const same = lineText === undefined || lineText === text.slice(0, LINE_CAP)
    rebuilt = lineAnchor(sections, section, line, same ? offset : 0)
  } else if (resolved.place === 'bar') rebuilt = barAnchor(sections, resolved.section, resolved.bar)
  else if (resolved.place === 'section') rebuilt = sectionAnchor(sections, resolved.section)
  else return undefined
  // (over the one it had, for what a newer app keeps in it. An anchor made here has every field that is known)
  const kept = { ...anchor, ...rebuilt } as AnnotationAnchor
  return sameAnchor(kept, anchor) ? undefined : kept
}

export function placeAnnotations(
  sections: ChartSection[],
  annotations: ChartAnnotation[]
): PlacedAnnotation[] {
  return annotations.map(annotation => {
    const resolved = resolveAnchor(sections, annotation.anchor)
    const { sure: _sure, ...placement } = resolved
    const healed = healedAnchor(sections, annotation.anchor, resolved)
    return { annotation, placement: placement as Placement, ...(healed && { healed }) }
  })
}
