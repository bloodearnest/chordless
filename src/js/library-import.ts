/**
 * Import an export into a library (docs/CHURCH_UI.md, "The About page"): the same zip `library-export.ts` makes, and a space's
 * export, read by `readExport`. It adds what the library lacks (a chart it has is not added twice, a setlist whose id it has is
 * left as it is) and deletes nothing. Who may is the same as who may export: a person's own Personal library, and a church's if
 * they are an admin of it (`adminChurches`).
 *
 * A church's setlists each belong to a team, and the export does not say which, so those it adds go to the church's default team
 * (the one this device chose, else the church's first: `chosen` is the id of the space it chose, read from this device if not given). The library is read whole to see what it has, so a setlist of another
 * team is never taken for a missing one.
 */
import type { ChordlessDB } from './db.ts'
import { defaultSpaceOf, getDefaultSpaceId } from './default-space.ts'
import { adminChurches, openLibrary } from './device-data.ts'
import { type LibraryRecord, LibraryRegistry } from './libraries-db.ts'
import { isOneOfMine, listSpaces } from './space.ts'
import { importIntoSpace, type SpaceExport } from './space-export.ts'
import type { TransferReport } from './space-transfer.ts'
import { t } from './text.ts'
import { UserError } from './utils/errors.ts'

/** The team the setlists an import adds will go to: none for a Personal library */
export interface ImportTeam {
  id: string
  name: string
}

async function libraryOf(registry: LibraryRegistry, id: string): Promise<LibraryRecord> {
  const library = (await registry.listLibraries()).find(each => each.id === id)
  if (!library) throw new Error(`There is no library ${id} on this device`)
  return library
}

/** Whether the person may import into the library: their own Personal one, or a church's they are an admin of */
async function mayImport(library: LibraryRecord): Promise<boolean> {
  return library.kind === 'personal' || (await adminChurches()).has(library.churchId ?? '')
}

/** The team a church's imported setlists would go to, or null for a Personal library (they have none) */
async function teamOf(library: LibraryRecord, chosen: string | null): Promise<ImportTeam | null> {
  if (library.kind === 'personal') return null
  // (a team the person is on: one they do not follow is not set up here)
  const spaces = (await listSpaces()).filter(
    space => space.team?.churchId === library.churchId && isOneOfMine(space)
  )
  const target = defaultSpaceOf(spaces, chosen)
  if (!target?.team) throw new UserError(t('about-data-import-no-team'))
  return { id: target.team.id, name: target.name }
}

/**
 * The team the setlists that an import into this library adds would go to, to say so before it is made.
 * @throws if the person may not import into it, or it has no team to put setlists in
 */
export async function importTeamOf(
  id: string,
  given?: LibraryRegistry,
  chosen: string | null = getDefaultSpaceId()
): Promise<ImportTeam | null> {
  const registry = given ?? new LibraryRegistry()
  await registry.init()
  try {
    const library = await libraryOf(registry, id)
    if (!(await mayImport(library))) throw new UserError(t('about-data-import-admin'))
    return await teamOf(library, chosen)
  } finally {
    // (a registry that was given is its giver's to close)
    if (!given) registry.db?.close()
  }
}

/** The library as the import sees it: read whole, and a setlist it adds is stamped with the team (only the ones it adds are saved) */
function intoTeam(db: ChordlessDB, team: ImportTeam | null): ChordlessDB {
  if (!team) return db
  return new Proxy(db, {
    get(target, property) {
      if (property === 'saveSetlist')
        return (setlist: Parameters<ChordlessDB['saveSetlist']>[0]) =>
          target.saveSetlist({ ...setlist, teamId: team.id })
      const value = Reflect.get(target, property, target)
      // (a method is bound to the database, whose private members it needs; a property is as it is)
      /* v8 ignore next -- the import reads no property of the database that is not a method */
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

/**
 * Add what an export holds to the library with this id.
 * @throws if there is no such library, the person may not import into it, or it has no team to put setlists in
 */
export async function importIntoLibrary(
  id: string,
  exported: SpaceExport,
  given?: LibraryRegistry,
  chosen: string | null = getDefaultSpaceId()
): Promise<TransferReport> {
  const registry = given ?? new LibraryRegistry()
  await registry.init()
  try {
    const library = await libraryOf(registry, id)
    if (!(await mayImport(library))) throw new UserError(t('about-data-import-admin'))
    const team = await teamOf(library, chosen)
    const db = await openLibrary(library)
    try {
      return await importIntoSpace(exported, intoTeam(db, team))
    } finally {
      db.db?.close()
    }
  } finally {
    if (!given) registry.db?.close()
  }
}
