/**
 * A space's CCLI licence number (docs/CCLI.md), kept on the space on this device. (A church's licence is the church's: its
 * page.)
 */
import type { Space } from '../data-types.ts'
import { updateSpace } from './space.ts'

/** A chart from SongSelect carried this number. A space with none takes it, silently. */
export async function noteLicence(space: Space, licence: string): Promise<void> {
  if (!space.ccliLicence) await updateSpace(space.id, { ccliLicence: licence })
}
