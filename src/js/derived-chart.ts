/**
 * What a lead sheet makes of a song, with the song's ChordPro to hand (`docs/DERIVED_CHARTS.md`, "Who makes what"): the ChordPro made from
 * its score (`sheet-chart.ts`: the sheet's sections and chords, with the line ends of the song's own ChordPro, where it has one), and what the difference detector finds between the two,
 * which decides whether the song is one row or two. The Worker runs this where it reads a PDF; nothing here reads or writes stored data.
 */
import { compareCharts, DETECTOR_VERSION, type SectionComparison } from './chart-diff.ts'
import { deriveSections, toChordPro } from './derive-chordpro.ts'
import type { Score } from './score.ts'
import { sheetChart } from './sheet-chart.ts'
import { noteToSemitone } from './transpose.ts'
import { sha256Hex } from './utils/bytes.ts'

/** The version of the generator (`sheet-chart.ts`, and what it uses): raised when what it makes from a score changes */
export const GENERATOR_VERSION = 12

/** What the detector found in a section: the numbers, and the label to say them by */
export interface SectionSummary {
  label: string
  differences: number
  variations: number
}

/** What the detector found between a ChordPro and the ChordPro made from its lead sheet, as a library keeps it (`detection`) */
export interface Detection {
  detector: number
  generator: number
  /** SHA-256 of the ChordPro and of the lead sheet (MusicXML) that were compared */
  chart: string
  sheet: string
  /** Whether the two are in one key: null where the ChordPro names none */
  key: boolean | null
  /** The sections of the ChordPro, and of the chart made from the lead sheet */
  sections: SectionSummary[]
  sheetSections: SectionSummary[]
}

/** What a song becomes: one row (they agree), two rows (they do not), or one row made from the lead sheet alone (there is no ChordPro) */
export type Proposal = 'one-row' | 'two-rows' | 'sheet-only'

export interface Derived {
  /** The ChordPro made from the lead sheet, with the layout of the song's ChordPro where it has one */
  generated: string
  /**
   * The key the lead sheet is written in, as a key name: the ChordPro's own where the two are in one key (or it names none of its own, so
   * the sheet's major key), else the sheet's major key: a minor key cannot be told from its relative major by the key signature
   */
  sheetKey: string
  /** What the detector found: null where there is no ChordPro to compare */
  detection: Detection | null
  proposal: Proposal
}

/** Whether a ChordPro has anything in it to compare (a chord or a word, not only its directives) */
function hasContent(chordpro: string | null): chordpro is string {
  return chordpro !== null && /\S/.test(chordpro.replace(/\{[^}]*\}/g, ''))
}

/** The names of the major keys from seven flats to seven sharps */
const MAJOR_KEYS = [
  'Cb',
  'Gb',
  'Db',
  'Ab',
  'Eb',
  'Bb',
  'F',
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F#',
  'C#',
]

/** The key a ChordPro names for itself, as written (`Am`, `F#`), or null */
const chartKeyText = (chordpro: string) => /\{key:\s*([A-G][#b]?m?)/i.exec(chordpro)?.[1] ?? null

/** The tonic of a ChordPro's `{key:}` as a major key (a minor key is its relative major), or null where it names none */
function chartTonic(chordpro: string): number | null {
  const named = /\{key:\s*([A-G][#b]?)\s*(m(?!aj)|min)?/i.exec(chordpro)
  if (!named) return null
  const tonic = noteToSemitone((named[1] as string).replace(/^([a-g])/, c => c.toUpperCase()))
  return (tonic + (named[2] ? 3 : 0)) % 12
}

/** The tonic of a score's key signature, as a major key */
function sheetTonic(score: Score): number {
  const fifths = score.measures[0]?.fifths ?? 0
  return (((fifths * 7) % 12) + 12) % 12
}

/** The name of the major key of a score's key signature */
const sheetKeyName = (score: Score) =>
  MAJOR_KEYS[Math.max(-7, Math.min(7, score.measures[0]?.fifths ?? 0)) + 7] as string

const summarise = (sections: SectionComparison[]): SectionSummary[] =>
  sections.map(s => ({
    label: s.label,
    differences: s.differences.length,
    variations: s.variations.length,
  }))

/**
 * Make the ChordPro of a lead sheet and say how it differs from the song's ChordPro (`null`, or a text with no words, where the song
 * has none). The two are compared as `toChordPro` writes the sheet, with nothing taken from the ChordPro (its spelling and line ends
 * would hide a difference in the words); what is offered is the sheet's own chart (`sheetChart`).
 */
export async function deriveFromLeadSheet(
  score: Score,
  musicxml: string,
  chordpro: string | null
): Promise<Derived> {
  if (!hasContent(chordpro)) {
    const key = sheetKeyName(score)
    return {
      generated: sheetChart(score, null, { key }),
      sheetKey: key,
      detection: null,
      proposal: 'sheet-only',
    }
  }
  const chart = chartTonic(chordpro)
  const shift = chart === null ? 0 : (((chart - sheetTonic(score)) % 12) + 12) % 12
  let comparison = compareCharts(chordpro, toChordPro(deriveSections(score)), { shift })
  let lastRowLastPass = false
  // (a box with more endings than rows of words may sing its last row the last time, not its own: read so, the chart may agree)
  const differences = (c: typeof comparison) =>
    [...c.chart, ...c.sheet].reduce((sum, section) => sum + section.differences.length, 0)
  if (differences(comparison) > 0) {
    const other = toChordPro(deriveSections(score, { lastRowLastPass: true }))
    const theirs = compareCharts(chordpro, other, { shift })
    if (differences(theirs) < differences(comparison)) {
      lastRowLastPass = true
      comparison = theirs
    }
  }
  const detection: Detection = {
    detector: DETECTOR_VERSION,
    generator: GENERATOR_VERSION,
    chart: await sha256Hex(chordpro),
    sheet: await sha256Hex(musicxml),
    key: chart === null ? null : shift === 0,
    sections: summarise(comparison.chart),
    sheetSections: summarise(comparison.sheet),
  }
  const different =
    detection.key === false ||
    [...detection.sections, ...detection.sheetSections].some(s => s.differences > 0)
  const sheetKey =
    detection.key === false ? sheetKeyName(score) : (chartKeyText(chordpro) ?? sheetKeyName(score))
  return {
    generated: sheetChart(score, chordpro, { key: sheetKey, lastRowLastPass }),
    sheetKey,
    detection,
    proposal: different ? 'two-rows' : 'one-row',
  }
}
