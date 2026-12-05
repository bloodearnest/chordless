/**
 * What an import does with a song's lead sheet once it has read it (`docs/DERIVED_CHARTS.md`, "The import review"): the detector says whether the
 * song's ChordPro and its lead sheet agree, and the lead sheet is put on the song's own row where they do and on a row of its own where
 * they do not (`derived-rows.ts`). The person can say the other way: keep them as one version anyway.
 */
import type { SongRecord } from './data-types.ts'
import type { ChordlessDB } from './db.ts'
import { deriveFromLeadSheet } from './derived-chart.ts'
import { attachLeadSheet, type Choice } from './derived-rows.ts'
import type { Score } from './score.ts'
import { writeMusicXml } from './score-musicxml.ts'

/** What came of a lead sheet in an import */
export interface SettledSheet {
  /** One version (the lead sheet is on the song's row) or two (a version of its own, made from the lead sheet) */
  choice: Choice
  /** Whether the lead sheet could be kept */
  saved: boolean
  /** The sections of the ChordPro that differ from the lead sheet, by their labels (none for a chart that is only in another key) */
  differing: string[]
  /** Whether the two are in different keys */
  otherKey: boolean
}

/**
 * Put a song's lead sheet on its row or rows. `choice` is the person's, where they have one; else it is the detector's: two where it finds
 * a difference or another key, one where it does not (and where the song has too little to compare).
 */
export async function settleLeadSheet(
  db: ChordlessDB,
  song: SongRecord,
  chordproText: string,
  score: Score,
  choice?: Choice
): Promise<SettledSheet> {
  const musicxml = writeMusicXml(score)
  const derived = await deriveFromLeadSheet(score, musicxml, chordproText)
  const settled = choice ?? (derived.proposal === 'two-rows' ? 'two-rows' : 'one-row')
  const sections = derived.detection?.sections ?? []
  const found = {
    choice: settled,
    differing: [...sections, ...(derived.detection?.sheetSections ?? [])]
      .filter(section => section.differences > 0)
      .map(section => section.label),
    otherKey: derived.detection?.key === false,
  }
  try {
    await attachLeadSheet(db, (await db.getSong(song.uuid)) ?? song, { musicxml, derived }, settled)
    return { ...found, saved: true }
  } catch (error) {
    console.warn('[Import] Could not keep the lead sheet:', error)
    return { ...found, saved: false }
  }
}
