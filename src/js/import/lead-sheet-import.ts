/**
 * What an import does with a song's lead sheet once it has read it (docs/SONG_VERSIONS.md, "Import"): the song has two versions,
 * SongSelect's ChordPro and the one made from the lead sheet, with nothing asked. The detector says whether the two agree, which decides
 * which of them the song is (`derived-rows.ts`), and what the page says.
 */

import { deriveFromLeadSheet } from '../chart/derived-chart.ts'
import type { SongRecord } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { attachLeadSheet, pairOf } from '../library/derived-rows.ts'
import { listVersions } from '../library/song-choice.ts'
import type { Score } from '../score/score.ts'
import { writeMusicXml } from '../score/score-musicxml.ts'
import { originalSheet } from '../score/sheet-original.ts'
import { readOfMelody } from './lead-sheet.ts'

/** What came of a lead sheet in an import */
export interface ImportedSheet {
  /** Whether it says the same as the ChordPro chart */
  matches: boolean
  /** The sections that differ, by their labels (none for a chart that is only in another key) */
  differing: string[]
  /** Whether the two are in different keys */
  otherKey: boolean
  /** The lead sheet was the song's already */
  unchanged: boolean
  /** The song had a lead sheet before this one */
  had: boolean
  /** The version that has the lead sheet */
  version: SongRecord
  /** Whether the song lists both versions, the chart's and the lead sheet's, for a person to choose from */
  both: boolean
  /** The versions this made */
  made: SongRecord[]
}

/**
 * Put a song's lead sheet beside its ChordPro chart (`chart` is the chart's own version, with `chordproText` in it). It throws if it cannot be
 * kept: whoever saves the song then saves none of it (library-draft.ts)
 */
export async function importLeadSheet(
  db: ChordlessDB,
  chart: SongRecord,
  chordproText: string,
  score: Score
): Promise<ImportedSheet> {
  const musicxml = writeMusicXml(score)
  const derived = await deriveFromLeadSheet(score, musicxml, chordproText)
  const sections = [
    ...(derived.detection?.sections ?? []),
    ...(derived.detection?.sheetSections ?? []),
  ]
  const { sheet } = await pairOf(db, chart)
  const kept = await db.getScore(sheet?.uuid ?? chart.uuid)
  const found = {
    matches: derived.proposal !== 'two-rows',
    differing: sections.filter(section => section.differences > 0).map(section => section.label),
    otherKey: derived.detection?.key === false,
    // (what a person put right in it is no other sheet)
    unchanged: kept !== undefined && originalSheet(kept.xml) === musicxml,
    had: Boolean(kept),
  }
  const melody = readOfMelody(score)
  const range = melody && { low: melody.low, high: melody.high }
  const attached = await attachLeadSheet(db, chart, { musicxml, derived, range })
  const pair = await pairOf(db, attached.sheet)
  const { listed } = listVersions(await db.getSongVersions(chart.id))
  const both = Boolean(pair.sheet) && listed.some(({ uuid }) => uuid === pair.chart?.uuid)
  return { ...found, version: attached.sheet, both, made: attached.made }
}
