/**
 * Which sections of a chart may show the lead sheet's views, the bar grid and the notation (`docs/DERIVED_CHARTS.md`, "The detector"). They
 * need a section of the chart to agree with the sheet, and what the detector found says which do: a section with a difference gets neither,
 * and a chart that is in another key than its sheet gets neither anywhere. A chart that was not checked, or a section the detector did
 * not name, is as it was before: the views decide for themselves (`section-bars.ts`).
 */

import type { ChordlessDB } from './db.ts'
import { deriveFromLeadSheet } from './derived-chart.ts'
import { readMusicXml } from './score-musicxml-read.ts'

/** What a row keeps of the detector's result (`SongRecord.detection`) */
export type StoredDetection = Record<string, unknown> | null | undefined

/** Whether the section with this label of a chart may show the lead sheet's views */
export function sectionShowsSheet(detection: StoredDetection, label: string): boolean {
  if (!detection) return true
  if (detection.key === false) return false
  const sections = Array.isArray(detection.sections) ? (detection.sections as unknown[]) : []
  return !sections.some(section => {
    const found = section as { label?: unknown; differences?: unknown } | null
    return found?.label === label && typeof found.differences === 'number' && found.differences > 0
  })
}

/**
 * Check a row's chart against its lead sheet again, and keep the result: what is shown is compared with the chart the sheet makes, so an
 * edit that no longer agrees with its sheet is found. A row with no lead sheet, or no chart, is left as it is.
 */
export async function refreshDetection(db: ChordlessDB, uuid: string): Promise<void> {
  const song = await db.getSong(uuid)
  const score = await db.getScore(uuid)
  const chart = song && (await db.getChordPro(song.chordproFileId))
  if (!song || !score || !chart) return
  const sheet = readMusicXml(score.xml)
  if (!sheet) return
  const derived = await deriveFromLeadSheet(sheet, score.xml, chart.content)
  await db.updateSong(uuid, row => {
    row.detection = derived.detection ? { ...derived.detection } : null
  })
}
