/**
 * What an import does with a song's lead sheet once it has read it (docs/SONG_VERSIONS.md, "Import"): the song has two versions,
 * SongSelect's ChordPro and the one made from the lead sheet, with nothing asked. The detector says whether the two agree, which decides
 * which of them the song is (`derived-rows.ts`), and what the page says.
 */
import type { SongRecord } from './data-types.ts'
import type { ChordlessDB } from './db.ts'
import { deriveFromLeadSheet } from './derived-chart.ts'
import { attachLeadSheet, pairOf } from './derived-rows.ts'
import { readOfMelody } from './lead-sheet.ts'
import type { Score } from './score.ts'
import { writeMusicXml } from './score-musicxml.ts'
import { listVersions } from './song-choice.ts'

/** What came of a lead sheet in an import */
export interface ImportedSheet {
  /** Whether the lead sheet could be kept */
  saved: boolean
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
  /** The version that has the lead sheet, where it was kept */
  version?: SongRecord
  /** Whether the song lists both versions, the chart's and the lead sheet's, for a person to choose from */
  both: boolean
  /** The versions this made */
  made: SongRecord[]
}

/** Put a song's lead sheet beside its ChordPro chart (`chart` is the chart's own version, with `chordproText` in it) */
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
    unchanged: kept?.xml === musicxml,
    had: Boolean(kept),
  }
  try {
    const melody = readOfMelody(score)
    const range = melody && { low: melody.low, high: melody.high }
    const attached = await attachLeadSheet(db, chart, { musicxml, derived, range })
    const pair = await pairOf(db, attached.sheet)
    const { listed } = listVersions(await db.getSongVariants(chart.id))
    const both = Boolean(pair.sheet) && listed.some(({ uuid }) => uuid === pair.chart?.uuid)
    return { ...found, saved: true, version: attached.sheet, both, made: attached.made }
  } catch (error) {
    console.warn('[Import] Could not keep the lead sheet:', error)
    return { ...found, saved: false, both: false, made: [] }
  }
}
