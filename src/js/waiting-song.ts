/**
 * A song waiting to be imported (docs/IMPORT_WIZARD.md, "The queue"), and what it still needs before it can be saved. The rule is the owner's
 * (2026-12-25): a SongSelect song needs both its ChordPro and its lead sheet, in one key. Pure, so the list and the steps ask the same.
 */
import { fifthsOfKey, signatureMatchesKey } from './pitch.ts'

/** Which of a song's two files one is: its ChordPro, or its lead sheet's PDF */
export type SongPart = 'chart' | 'sheet'

interface SongFile {
  /** The key it is in: a lead sheet's is the major key of its signature, which its relative minor shares */
  key: string | null
  name: string | null
}

/** A song that waits, as the Worker lists it (worker/src/song-imports.ts) */
export interface WaitingSong {
  id: string
  version: number
  createdAt: string
  expiresAt: string
  title: string
  ccli: string | null
  songSelect: boolean
  /** The key picked on SongSelect's page, to start from in a setlist */
  pickedKey: string | null
  /** The files SongSelect does not have for the song */
  lacks: SongPart[]
  chart: SongFile | null
  sheet: SongFile | null
}

/** What stops a song being saved: a file it needs, or two that are in different keys */
export type Need = SongPart | 'one-key'

/** What a song needs before it can be saved, or null for nothing */
export function needOf({ chart, sheet, songSelect, lacks }: WaitingSong): Need | null {
  // (a song that is not SongSelect's is usually just its ChordPro. Without one it cannot be made yet, whoever's it is, but where
  // SongSelect has none)
  if (!chart && !(songSelect && sheet && lacks.includes('chart'))) return 'chart'
  if (!sheet && songSelect && !lacks.includes('sheet')) return 'sheet'
  if (!chart?.key || !sheet?.key) return null
  const signature = fifthsOfKey(sheet.key)
  return signature === null || signatureMatchesKey(signature, chart.key) ? null : 'one-key'
}
