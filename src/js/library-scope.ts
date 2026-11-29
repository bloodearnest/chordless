/**
 * Which local IndexedDB database a space is kept in (docs/DEVICE_LIBRARIES.md, "2b in slices"): its own, named for it, or, once
 * the device has moved into libraries, its library's, with a team's setlists only for a church's team. Behind a flag that is
 * off: until it is turned on every space is opened as it always was. A library the registry does not list yet (the move has
 * not run, or has not got to it) is opened as the space too, so nothing is ever opened that was not made.
 */
import type { LibraryScope } from './db.ts'
import { type LibraryRecord, LibraryRegistry } from './libraries-db.ts'

const FLAG = 'libraries'

/** Whether this device opens its spaces through libraries (set from the console while this is being built: `localStorage.libraries = '1'`) */
export function librariesOn(): boolean {
  try {
    return localStorage.getItem(FLAG) === '1'
    /* v8 ignore next 3 -- storage that is blocked fails every way, and the page would not run */
  } catch {
    return false
  }
}

let registry: LibraryRegistry | undefined
let known: Promise<LibraryRecord[]> | undefined

/** Read the registry again at the next ask (after a move made a library), and, for a test, use this registry */
export function forgetLibraries(use?: LibraryRegistry): void {
  known = undefined
  if (use) registry = use
}

async function libraries(): Promise<LibraryRecord[]> {
  known ??= (async () => {
    registry ??= new LibraryRegistry()
    await registry.init()
    return registry.listLibraries()
  })()
  return known
}

/** The scope to open a space with: none (its own database) unless the flag is on and the space has moved into a library */
export async function libraryScopeOf(spaceId: string): Promise<LibraryScope> {
  if (!librariesOn()) return {}
  try {
    const library = (await libraries()).find(each => each.movedFrom.includes(spaceId))
    if (!library) return {}
    const { getSpaceById } = await import('./space.ts')
    const team = (await getSpaceById(spaceId))?.team
    return {
      library: library.id,
      ...(team?.churchId ? { teamId: team.id } : {}),
    }
  } catch (error) {
    // (no registry to read: the space is opened as it was)
    console.warn('[Libraries] Could not read the libraries:', error)
    known = undefined
    return {}
  }
}

/** The name of the local IndexedDB database a space is kept in */
export async function databaseNameOf(spaceId: string): Promise<string> {
  return (await libraryScopeOf(spaceId)).library ?? spaceId
}
