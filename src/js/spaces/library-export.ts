/**
 * Export a library whole, as a zip in the format of a space's export (space-export.ts): every song, with its lead sheet, and the
 * setlists of all its teams, each with the team it is of. A church's also holds the church itself (`church.json`): its details, its
 * teams with their colours and its people with their roles and addresses. The whole library is read, so for a church it is the church's licence holder's to take out: who may
 * is `canTransfer` in device-data.ts (an admin of the church; the person's own Personal library).
 */

import { openLibrary } from '../app/device-data.ts'
import { readChurchForExport } from './church-data.ts'
import { LibraryRegistry } from './libraries-db.ts'
import { type BackupFile, handOver } from './space-backup.ts'
import { createExport, type ExportChurch, exportFileName } from './space-export.ts'

/**
 * Make the export of the library with this id as it is on this device and start the download; `name` is what the file is called
 * after. The browser is handed the file: it cannot be known that it was saved.
 * @throws if there is no such library on this device
 */
export async function downloadLibraryExport(
  id: string,
  name: string,
  given?: LibraryRegistry,
  readChurch: (churchId: string) => Promise<ExportChurch> = readChurchForExport
): Promise<BackupFile> {
  const registry = given ?? new LibraryRegistry()
  await registry.init()
  try {
    const library = (await registry.listLibraries()).find(each => each.id === id)
    if (!library) throw new Error(`There is no library ${id} on this device`)
    // (a church's library is the church's: its teams and people come with it, from the server, before anything is made)
    const church = library.kind === 'church' ? await readChurch(library.churchId ?? '') : null
    const db = await openLibrary(library)
    try {
      return handOver(
        await createExport(db, name, [], new Date(), false, church),
        exportFileName(name)
      )
    } finally {
      db.db?.close()
    }
  } finally {
    // (a registry that was given is its giver's to close)
    if (!given) registry.db?.close()
  }
}
