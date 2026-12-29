/**
 * Which local IndexedDB database a space is kept in (docs/DEVICE_LIBRARIES.md, "How it works"): its own, named for it, or, once
 * the device has moved into libraries, its library's, with a team's setlists only for a church's team. This is on
 * unless the device is set off (`librariesOn`): then every space is opened as it was before there were libraries. A library the registry does not list yet (the move has
 * not run, or has not got to it) is opened as the space too, so nothing is ever opened that was not made.
 */
import type { LibraryScope } from '../db.ts'
import { type LibraryRecord, LibraryRegistry } from './libraries-db.ts'

const FLAG = 'libraries'

/** Whether this device opens its spaces through libraries: on, unless this device is set off (`localStorage.libraries = '0'`, from the console) */
export function librariesOn(): boolean {
  try {
    return localStorage.getItem(FLAG) !== '0'
    /* v8 ignore next 3 -- storage that is blocked fails every way, and the page would not run */
  } catch {
    return true
  }
}

// Held from the app's start until the move has been made: a space opened before it would be written to its old database after
// the copy was taken, and what was written then would be left behind (everything reads the library once it is made)
type Held = { promise: Promise<void>; resolve: () => void }
let held: Held | undefined

/** From now, no space is opened until `releaseLibraries`: the move is about to be made */
export function holdLibraries(): void {
  if (held) return
  const next = {} as Held
  next.promise = new Promise<void>(resolve => {
    next.resolve = resolve
  })
  held = next
}

/** The move is made (or will not be): spaces are opened, in their libraries if they have moved */
export function releaseLibraries(): void {
  held?.resolve()
  held = undefined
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
  await held?.promise
  try {
    const all = await libraries()
    const { getSpaceById } = await import('./space.ts')
    const team = (await getSpaceById(spaceId))?.team
    // A space the move was made from, or a team of a church whose library is made, joined after it: the church's songs are
    // in the one library whichever team they are read through
    const library =
      all.find(each => each.movedFrom.includes(spaceId)) ??
      (team?.churchId ? all.find(each => each.id === `church-${team.churchId}`) : undefined)
    if (!library) return {}
    return { library: library.id, ...(team?.churchId ? { teamId: team.id } : {}) }
  } catch (error) {
    // A failed lookup cannot tell whether this space has already moved. Retry on the next open.
    known = undefined
    throw error
  }
}

/** The name of the local IndexedDB database a space is kept in */
export async function databaseNameOf(spaceId: string): Promise<string> {
  return (await libraryScopeOf(spaceId)).library ?? spaceId
}

/**
 * The spaces whose songs are listed, each library once: two teams of a church read the church's one library, so listing both
 * would show every song twice
 */
export async function onePerLibrary<T extends { id: string }>(spaces: T[]): Promise<T[]> {
  const seen = new Set<string>()
  const kept: T[] = []
  for (const space of spaces) {
    const library = (await libraryScopeOf(space.id)).library
    if (library) {
      if (seen.has(library)) continue
      seen.add(library)
    }
    kept.push(space)
  }
  return kept
}

/**
 * A space is taken off this device: what it holds in a library goes with it (a team's setlists in its church's library, or
 * everything in the Personal library), but not what its church's other teams share. Nothing for a space that is not kept in a
 * library (its own database is deleted with it).
 */
export async function removeFromLibrary(spaceId: string): Promise<void> {
  const scope = await libraryScopeOf(spaceId)
  if (!scope.library) return
  const { ChordlessDB } = await import('../db.ts')
  const db = new ChordlessDB(spaceId, 'local', scope)
  await db.init()
  try {
    if (scope.teamId) await db.removeTeamData()
    else await db.clearAll()
  } finally {
    db.db?.close()
  }
}
