/**
 * What an import does with a song's lead sheet once it has read it (`docs/DERIVED_CHARTS.md`, "The import review"): the detector says
 * whether the song's ChordPro chart and its lead sheet agree. Where they do, the lead sheet is put on the song's own row. Where they do
 * not, nothing is written until the person chooses (`SheetPick`): both, as two versions; only the ChordPro chart; or only the lead
 * sheet's version (`derived-rows.ts`).
 */
import type { SongRecord } from './data-types.ts'
import type { ChordlessDB } from './db.ts'
import { type Derived, deriveFromLeadSheet } from './derived-chart.ts'
import {
  attachLeadSheet,
  keepOnlyChordPro,
  keepOnlyLeadSheet,
  leadSheetRowOf,
  withHeader,
} from './derived-rows.ts'
import type { Score } from './score.ts'
import { writeMusicXml } from './score-musicxml.ts'

/** What the person keeps of a song whose lead sheet does not match its ChordPro chart */
export type SheetPick = 'both' | 'chordpro' | 'sheet'

/** What the detector makes of a song's lead sheet and its ChordPro chart, with nothing written */
export interface SheetAnalysis {
  musicxml: string
  derived: Derived
  /** The sections of the ChordPro chart that differ from the lead sheet, by their labels (none for a chart that is only in another key) */
  differing: string[]
  /** Whether the two are in different keys */
  otherKey: boolean
  /** Whether they do not agree (and, where the song does not have this lead sheet already, the person chooses) */
  differs: boolean
  /** Whether the song has this lead sheet already, as it is */
  unchanged: boolean
  /** Whether the song had a lead sheet before this one */
  had: boolean
  /** The ChordPro made from the lead sheet, as the version made from it would have it (for the person to see) */
  preview: string
}

/** What came of a lead sheet in an import */
export interface SettledSheet {
  /** The two agree, and the lead sheet is on the song's row; or what the person chose where they do not */
  outcome: 'matched' | SheetPick
  /** Whether the lead sheet could be kept */
  saved: boolean
  differing: string[]
  otherKey: boolean
  /** The lead sheet was the song's already */
  unchanged: boolean
  /** The song had a lead sheet before this one */
  had: boolean
  /** The version made from the lead sheet, where both are kept: its uuid and the key it is in (to add to a setlist) */
  version?: { uuid: string; key: string }
}

/** Read what a lead sheet and a ChordPro chart make of each other, and write nothing */
export async function analyseLeadSheet(
  db: ChordlessDB,
  song: SongRecord,
  chordproText: string,
  score: Score
): Promise<SheetAnalysis> {
  const musicxml = writeMusicXml(score)
  const derived = await deriveFromLeadSheet(score, musicxml, chordproText)
  const sections = [
    ...(derived.detection?.sections ?? []),
    ...(derived.detection?.sheetSections ?? []),
  ]
  const kept = await db.getScore(song.uuid)
  // (the song has this lead sheet already if its own row has it, or the version made from it)
  const made = await leadSheetRowOf(db, song)
  const has = kept?.xml === musicxml || (made && (await db.getScore(made.uuid))?.xml === musicxml)
  return {
    musicxml,
    derived,
    differing: sections.filter(section => section.differences > 0).map(section => section.label),
    otherKey: derived.detection?.key === false,
    differs: derived.proposal === 'two-rows',
    unchanged: Boolean(has),
    had: Boolean(kept ?? made),
    preview: withHeader(derived.generated, song.title, derived.sheetKey),
  }
}

/**
 * Put a song's lead sheet on its row or rows, as the person chose: where the two agree there is nothing to choose (`pick` is not given),
 * and the lead sheet goes on the song's own row.
 */
export async function settleLeadSheet(
  db: ChordlessDB,
  song: SongRecord,
  analysis: SheetAnalysis,
  pick?: SheetPick
): Promise<SettledSheet> {
  const found = {
    differing: analysis.differing,
    otherKey: analysis.otherKey,
    unchanged: analysis.unchanged,
    had: analysis.had,
  }
  const outcome = analysis.differs ? (pick ?? 'both') : 'matched'
  const sheet = { musicxml: analysis.musicxml, derived: analysis.derived }
  try {
    const current = (await db.getSong(song.uuid)) ?? song
    if (outcome === 'matched') await attachLeadSheet(db, current, sheet, 'one-row')
    else if (outcome === 'chordpro') await keepOnlyChordPro(db, current)
    else if (outcome === 'sheet') await keepOnlyLeadSheet(db, current, sheet)
    else await attachLeadSheet(db, current, sheet, 'two-rows')
    const made = outcome === 'both' ? await leadSheetRowOf(db, current) : undefined
    return {
      ...found,
      outcome,
      saved: true,
      ...(made ? { version: { uuid: made.uuid, key: made.key ?? analysis.derived.sheetKey } } : {}),
    }
  } catch (error) {
    console.warn('[Import] Could not keep the lead sheet:', error)
    return { ...found, outcome, saved: false }
  }
}
