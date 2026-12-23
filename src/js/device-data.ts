/**
 * What this device keeps for Chordless, for the This device page (docs/CHURCH_UI.md): the browser's total for the site, the app's
 * own files, the pads and media, and what each library holds (Personal, and each church's). The size of a library is an
 * estimate (the text of its charts and the JSON of its setlists), because the browser reports one figure for the whole site
 * and none for each local IndexedDB database; Chrome and Edge add one for all the databases together.
 */
import { ChordlessDB } from './db.ts'
import { type LibraryRecord, LibraryRegistry } from './libraries-db.ts'
import { contentsOf } from './space-transfer.ts'

/** The Cache Storage cache the pad sets' audio is kept in (pad-set-service.ts); every other cache is the app's own files */
const PAD_CACHE = 'padsets-cache-v1'

export interface DeviceStorage {
  /** What the browser says the site uses in all, or null if it does not say */
  usage: number | null
  /** The size of the app's own files (every cache but the pads') */
  appFiles: number
  /** The size of the pad sets' audio kept for offline use */
  pads: number
  /** What the local IndexedDB databases use together, where the browser says (Chrome, Edge), else null */
  databases: number | null
}

/** The size of what a cache holds: from each response's own length where it says, else by reading it */
async function cacheBytes(cache: Cache): Promise<number> {
  let total = 0
  for (const response of await cache.matchAll()) {
    const length = Number(response.headers.get('content-length'))
    total += length > 0 ? length : (await response.blob()).size
  }
  return total
}

/** What the browser says of the site's storage, and the size of the app's files and of the pads, which it does not say */
export async function deviceStorage(): Promise<DeviceStorage> {
  const estimate = (await navigator.storage?.estimate?.().catch(() => null)) as
    | (StorageEstimate & { usageDetails?: { indexedDB?: number } })
    | null
    | undefined
  let appFiles = 0
  let pads = 0
  if (typeof caches !== 'undefined')
    for (const name of await caches.keys()) {
      const bytes = await cacheBytes(await caches.open(name))
      if (name === PAD_CACHE) pads += bytes
      else appFiles += bytes
    }
  return {
    usage: estimate?.usage ?? null,
    appFiles,
    pads,
    databases: estimate?.usageDetails?.indexedDB ?? null,
  }
}

/** What one library holds: its songs once, the setlists of all its teams, and about how big they are */
export interface LibraryContents {
  id: string
  kind: LibraryRecord['kind']
  /** Whether this person may take it out (export) and put into it (import): their own Personal library, or a church's if they are an admin of it */
  canTransfer: boolean
  /** The church's name (a Personal library has none: the page names it) */
  name: string
  /** The church it is of (none for a Personal library) */
  churchId?: string
  songs: number
  setlists: number
  bytes: number
}

/** The churches this person is an admin of (an admin of a church is one on every team space of it that is on this device) */
export async function adminChurches(): Promise<Set<string>> {
  const { listSpaces } = await import('./space.ts')
  return new Set(
    (await listSpaces()).flatMap(space =>
      space.team?.churchId && space.team.role === 'admin' ? [space.team.churchId] : []
    )
  )
}

/** A library's local IndexedDB database, opened whole (no team is given: all the library's setlists, not one team's) */
export async function openLibrary(library: LibraryRecord): Promise<ChordlessDB> {
  const db = new ChordlessDB(library.movedFrom[0] ?? library.id, 'local', { library: library.id })
  await db.init()
  return db
}

/** What each library on this device holds, Personal first and then the churches by name */
export async function libraryContents(given?: LibraryRegistry): Promise<LibraryContents[]> {
  const registry = given ?? new LibraryRegistry()
  await registry.init()
  try {
    const found: LibraryContents[] = []
    const admins = await adminChurches()
    for (const library of await registry.listLibraries()) {
      const db = await openLibrary(library)
      try {
        const { songs, setlists } = await contentsOf(db)
        found.push({
          id: library.id,
          kind: library.kind,
          ...(library.churchId ? { churchId: library.churchId } : {}),
          canTransfer: library.kind === 'personal' || admins.has(library.churchId ?? ''),
          name: library.name,
          songs: songs.count,
          setlists: setlists.count,
          bytes: songs.bytes + setlists.bytes,
        })
      } finally {
        db.db?.close()
      }
    }
    return found.sort(
      (a, b) =>
        Number(b.kind === 'personal') - Number(a.kind === 'personal') ||
        a.name.localeCompare(b.name)
    )
  } finally {
    // (a registry that was given is its giver's to close)
    if (!given) registry.db?.close()
  }
}
