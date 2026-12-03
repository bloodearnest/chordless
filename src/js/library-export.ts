/**
 * Export a library whole, as a zip in the format of a space's export (space-export.ts): every song, with its lead sheet, and the
 * setlists of all its teams. The whole library is read, so for a church it is the church's licence holder's to take out: who may
 * is `canTransfer` in device-data.ts (an admin of the church; the person's own Personal library).
 */
import { openLibrary } from './device-data.ts'
import { LibraryRegistry } from './libraries-db.ts'
import { type BackupFile, handOver } from './space-backup.ts'
import { createExport, exportFileName } from './space-export.ts'

/**
 * Make the export of the library with this id as it is on this device and start the download; `name` is what the file is called
 * after. The browser is handed the file: it cannot be known that it was saved.
 * @throws if there is no such library on this device
 */
export async function downloadLibraryExport(
  id: string,
  name: string,
  given?: LibraryRegistry
): Promise<BackupFile> {
  const registry = given ?? new LibraryRegistry()
  await registry.init()
  try {
    const library = (await registry.listLibraries()).find(each => each.id === id)
    if (!library) throw new Error(`There is no library ${id} on this device`)
    const db = await openLibrary(library)
    try {
      return handOver(await createExport(db, name), exportFileName(name))
    } finally {
      db.db?.close()
    }
  } finally {
    // (a registry that was given is its giver's to close)
    if (!given) registry.db?.close()
  }
}
