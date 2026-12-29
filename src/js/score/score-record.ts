/**
 * Making a song's melody record (docs/LEAD_SHEETS.md): the MusicXML score, the key it is in, and the
 * hash of the score, which is how the sync tells that it changed here.
 */
import type { ScoreRecord } from '../data-types.ts'
import { hashText } from '../utils/hash.ts'

/** A record for the song `uuid` (a new one, or the one of `previous` changed): not yet on the server until it is synced */
export function scoreRecord(
  uuid: string,
  xml: string,
  key: string | null,
  previous?: ScoreRecord
): ScoreRecord {
  const now = new Date().toISOString()
  return {
    ...previous,
    uuid,
    xml,
    key,
    createdDate: previous?.createdDate ?? now,
    modifiedDate: now,
    contentHash: hashText(xml),
  }
}
