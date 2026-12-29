/**
 * Checking a row's chart against its lead sheet again (`docs/DERIVED_CHARTS.md`, "The detector"). What is shown does not wait on the result: the
 * bar grid and the notation are drawn from the lead sheet whatever the chart says (`section-bars.ts`). The result is what the import and an edit
 * keep, to say where a version agrees with its sheet.
 */

import { deriveFromLeadSheet } from '../chart/derived-chart.ts'
import type { ChordlessDB } from '../db.ts'
import { readMusicXml } from '../score/score-musicxml-read.ts'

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
