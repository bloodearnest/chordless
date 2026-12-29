/** The lead sheet a song is shown as (docs/LEAD_SHEETS.md), by <song-content> on a page and by the print */
import type { ScoreRecord } from '../data-types.ts'
import { melodyOfRecord } from './melody-analysis.ts'
import type { Score } from './score.ts'

/** A melody, the key it is written in, and the key to show it in */
export interface ShownScore {
  melody: Score
  key: string
  songKey: string
}

/** The melody a record gives, and its key (the song's own when the record names none); null if there is none */
export function scoreWithKey(
  record: ScoreRecord | undefined,
  songKey: string | null | undefined
): { melody: Score; key: string } | null {
  const melody = record && melodyOfRecord(record)
  return melody && record ? { melody, key: record.key || songKey || '' } : null
}
