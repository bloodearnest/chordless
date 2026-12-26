/**
 * Saving the waiting songs that nothing has to be asked of, all at once (docs/IMPORT_WIZARD.md, "The queue"). Those that a person should
 * look at are left on the list, with why. Asked again it does no harm: a song that is saved already is the same song.
 */
import type { ChordlessDB } from './db.ts'
import { previewImport } from './preview-import.ts'
import { type Look, lookAt, noteLicenceOf, nothingAsked, saveWaiting } from './save-waiting.ts'
import type { SavedSong } from './saved-songs.ts'
import type { songImports, WaitingImport } from './song-imports.ts'
import { getSpaceById } from './space.ts'
import { keepOnServer } from './stage-pdf.ts'
import { startingKey } from './starting-key.ts'
import { workerConnection } from './worker-connection.ts'

/** How many songs are saved before they are sent: what is sent is done with, if the page is closed */
const AT_ONCE = 20

/** A waiting song that is saved on this device, and the version its lead sheet's PDF is of: null for one with none */
interface Saved {
  id: string
  pdfOf: string | null
}

/** Have saved songs, and their PDFs, reach the server, and take them off the list. Until then they go on waiting there: nothing is lost */
export async function sendSaved(
  spaceId: string,
  saved: Saved[],
  remove: (id: string) => Promise<void>,
  keep = keepOnServer
): Promise<void> {
  const pdfs = new Map(saved.flatMap(({ id, pdfOf }) => (pdfOf ? [[pdfOf, { import: id }]] : [])))
  await keep(
    await getSpaceById(spaceId),
    pdfs,
    /* v8 ignore next -- wiring to the real sync: the order (sync, then each move) is tested in stage-pdf.node.test.ts */
    async id => (await import('./space-data-runtime.ts')).syncSpaceDataFor(id),
    workerConnection()
  )
  for (const { id } of saved) await remove(id)
}

/** Save the songs with these ids that need no looking at. `did` is told of each as it is done: the song it is, or why it is not saved */
export async function saveReady(
  ids: string[],
  {
    db,
    api,
    importUser,
    keep,
    did,
  }: {
    db: ChordlessDB
    api: Pick<typeof songImports, 'get' | 'remove'>
    importUser: string | undefined
    keep?: typeof keepOnServer
    did: (id: string, done: SavedSong | Look) => void
  }
): Promise<void> {
  for (let from = 0; from < ids.length; from += AT_ONCE) {
    const saved: Saved[] = []
    for (const id of ids.slice(from, from + AT_ONCE)) {
      const whole = await api.get(id)
      // (a song is only ready with its ChordPro: needOf)
      const preview = await previewImport(whole as WaitingImport & { chordpro: string }, db)
      const look = lookAt(preview)
      if (look) did(id, look)
      else {
        await noteLicenceOf(preview, db.spaceId)
        const { song, pdfOf } = await saveWaiting(db, preview, nothingAsked(preview), importUser)
        saved.push({ id, pdfOf: preview.sheet ? pdfOf.uuid : null })
        did(id, { uuid: song.uuid, key: startingKey(song.key, whole.import.pickedKey) })
      }
    }
    if (saved.length) await sendSaved(db.spaceId, saved, api.remove, keep)
  }
}
