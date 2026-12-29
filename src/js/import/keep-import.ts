/** What the import pages share once a song is saved on this device: the library's record of where it is from, and its way to the server */

import { workerConnection } from '../account/worker-connection.ts'
import type { SongRecord } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { sourceToImprove } from '../library/library-repair.ts'
import { SONGSELECT } from '../library/song-source.ts'
import { getSpaceById } from '../spaces/space.ts'
import { t } from '../text.ts'
import { toast } from '../toast.ts'
import { errorMessage } from '../utils/errors.ts'
import { keepOnServer, type StagedPdfs } from './stage-pdf.ts'

/**
 * Make what was imported reach the server (`stage-pdf.ts`): the songs are synced, and the staged PDFs made their songs' PDFs. The import
 * is written on this device first, so a failure says so, with a way to try again: nothing is lost, and what is waiting is still in `staged`.
 */
export async function keepImport(
  spaceId: string,
  staged: StagedPdfs,
  keep = keepOnServer
): Promise<void> {
  try {
    await keep(
      await getSpaceById(spaceId),
      staged,
      /* v8 ignore next 2 -- wiring to the real sync: the order (sync, then each move) is tested in stage-pdf.node.test.ts */
      async id => (await import('../sync/space-data-runtime.ts')).syncSpaceDataFor(id),
      workerConnection()
    )
  } catch (error) {
    console.error('[Import] Could not save the import to the server:', error)
    toast(t('import-not-on-server'), {
      kind: 'error',
      details: errorMessage(error),
      action: { label: t('action-try-again'), run: () => keepImport(spaceId, staged, keep) },
    })
  }
}

/**
 * The library's record of where a chart is from said a file, or nothing, and it is SongSelect's: it catches up. The song as it now is,
 * if it did.
 */
export async function catchUpSource(
  db: ChordlessDB,
  song: SongRecord,
  origin: string | undefined
): Promise<SongRecord | undefined> {
  if (origin !== SONGSELECT || !sourceToImprove(song.importSource)) return undefined
  return db.updateSong(song.uuid, stored => {
    stored.importSource = SONGSELECT
    stored.metadataChangedAt = new Date().toISOString()
  })
}
