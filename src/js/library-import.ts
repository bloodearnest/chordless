/**
 * Import an export into a library (docs/CHURCH_UI.md, "The About page"): the same zip `library-export.ts` makes, and a space's
 * export, read by `readExport`. It adds what the library lacks (a chart it has is not added twice, a setlist whose id it has is
 * left as it is) and deletes nothing. Who may is the same as who may export: a person's own Personal library, and a church's if
 * they are an admin of it (`adminChurches`).
 *
 * A church's export holds the church (`church.json`): its teams, and each setlist is of one. A setlist goes to the team of that
 * name in this church; a team the church lacks is added (with its colour), as an admin may; a setlist of a team that is archived
 * in the file, or of none, goes to the church's default team (the one this device chose, else the church's first). The library is
 * read whole to see what it has, so a setlist of another team is never taken for a missing one.
 */
import { churchClient } from './church-client.ts'
import type { ChordlessDB } from './db.ts'
import { defaultSpaceOf, getDefaultSpaceId } from './default-space.ts'
import { adminChurches, openLibrary } from './device-data.ts'
import { type LibraryRecord, LibraryRegistry } from './libraries-db.ts'
import { isOneOfMine, listSpaces } from './space.ts'
import { importIntoSpace, type SpaceExport } from './space-export.ts'
import type { TransferReport } from './space-transfer.ts'
import type { MemberRole } from './team-roles.ts'
import { t } from './text.ts'
import { UserError } from './utils/errors.ts'

/** A team of the church */
export interface ImportTeam {
  id: string
  name: string
}

/** What an import would do, to say so before it is made */
export interface ImportPlan {
  /** Where the setlists that are of no team the church has go: none for a Personal library (it has no teams) */
  team: ImportTeam | null
  /** The names of the teams the file has that the church lacks, which the import adds */
  teamsToAdd: string[]
}

/** A person in a church's file who is not a member of the church yet: who to invite, as what, onto which teams */
export interface ImportInvite {
  email: string
  name: string | null
  role: MemberRole
  /** The church's teams to invite them to: the ones they were on, as they are here */
  teamIds: string[]
  teamNames: string[]
}

/** What an import did */
export type ImportResult = TransferReport & {
  teamsAdded: string[]
  /** The people in a church's file who are not in the church, to be invited (nothing is sent: the admin does, one by one) */
  toInvite: ImportInvite[]
  /** False if the file has people and the church's own could not be read (offline), so none were listed */
  peopleChecked: boolean
}

/** The calls to the server that an import makes (a test gives its own): adding a team, and who the church's people are */
export type TeamAdder = Pick<typeof churchClient, 'addTeam' | 'setTeamColour' | 'members'>

async function libraryOf(registry: LibraryRegistry, id: string): Promise<LibraryRecord> {
  const library = (await registry.listLibraries()).find(each => each.id === id)
  if (!library) throw new Error(`There is no library ${id} on this device`)
  return library
}

/** Whether the person may import into the library: their own Personal one, or a church's they are an admin of */
async function mayImport(library: LibraryRecord): Promise<boolean> {
  return library.kind === 'personal' || (await adminChurches()).has(library.churchId ?? '')
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The teams of a church that this person is on and has set up here, which are the church's teams on this device */
async function teamsHere(
  library: LibraryRecord
): Promise<{ id: string; name: string; spaceId: string }[]> {
  // (a team the person is on: one they do not follow is not set up here)
  return (await listSpaces()).flatMap(space =>
    // (a Personal space has no team, and a Personal library no church: they are not each other's)
    space.team && space.team.churchId === library.churchId && isOneOfMine(space)
      ? [{ id: space.team.id, name: space.name, spaceId: space.id }]
      : []
  )
}

/** What the library would do with an export: where its stray setlists go, and which teams it would add */
async function planFor(
  library: LibraryRecord,
  exported: SpaceExport,
  chosen: string | null
): Promise<ImportPlan> {
  if (library.kind === 'personal') return { team: null, teamsToAdd: [] }
  const here = await teamsHere(library)
  const spaces = (await listSpaces()).filter(space => here.some(team => team.spaceId === space.id))
  const target = defaultSpaceOf(spaces, chosen)
  const live = (exported.church?.teams ?? []).filter(team => !team.archived)
  const teamsToAdd = live
    .filter(team => !here.some(each => same(each.name, team.name)))
    .map(team => team.name)
  const team = target?.team ? { id: target.team.id, name: target.name } : null
  // (a church with no team here that the file gives teams to has somewhere to put them once they are added)
  if (!team && teamsToAdd.length === 0) throw new UserError(t('about-data-import-no-team'))
  return { team, teamsToAdd }
}

/**
 * What an import of this export into this library would do, to say so before it is made.
 * @throws if the person may not import into it, or it has no team to put setlists in
 */
export async function importPlanOf(
  id: string,
  exported: SpaceExport,
  given?: LibraryRegistry,
  chosen: string | null = getDefaultSpaceId()
): Promise<ImportPlan> {
  const registry = given ?? new LibraryRegistry()
  await registry.init()
  try {
    const library = await libraryOf(registry, id)
    if (!(await mayImport(library))) throw new UserError(t('about-data-import-admin'))
    return await planFor(library, exported, chosen)
  } finally {
    // (a registry that was given is its giver's to close)
    if (!given) registry.db?.close()
  }
}

/** The library as the import sees it: read whole, and a setlist it adds is stamped with its team (only the ones it adds are saved) */
function intoTeams(db: ChordlessDB, teamOf: (setlist: { teamId?: string }) => string): ChordlessDB {
  return new Proxy(db, {
    get(target, property) {
      if (property === 'saveSetlist')
        return (setlist: Parameters<ChordlessDB['saveSetlist']>[0]) =>
          target.saveSetlist({ ...setlist, teamId: teamOf(setlist) })
      const value = Reflect.get(target, property, target)
      // (a method is bound to the database, whose private members it needs; a property is as it is)
      /* v8 ignore next -- the import reads no property of the database that is not a method */
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

/** Add the teams the file has that the church lacks, and say which team of the church each of the file's teams is */
async function teamsFor(
  library: LibraryRecord,
  exported: SpaceExport,
  api: TeamAdder
): Promise<{ ids: Map<string, string>; added: string[] }> {
  const ids = new Map<string, string>()
  const added: string[] = []
  const here = await teamsHere(library)
  // (a church library has its church's id)
  const churchId = library.churchId as string
  for (const team of (exported.church?.teams ?? []).filter(each => !each.archived)) {
    const found = here.find(each => same(each.name, team.name))
    if (found) {
      ids.set(team.id, found.id)
      continue
    }
    // (the team is one the plan said would be added)
    try {
      const made = await api.addTeam(churchId, team.name)
      ids.set(team.id, made.id)
      added.push(team.name)
      if (team.colour) await api.setTeamColour(churchId, made.id, team.colour)
    } catch {
      throw new UserError(t('about-data-import-church-offline'))
    }
  }
  return { ids, added }
}

/**
 * The people in the file that the church does not have: those whose address is not one of a member's and who are not a member
 * by id. Each is for the teams they were on that are teams here, else the default team (a person is invited to at least one).
 */
async function peopleToInvite(
  library: LibraryRecord,
  exported: SpaceExport,
  ids: Map<string, string>,
  fallback: ImportTeam | null,
  api: TeamAdder
): Promise<{ toInvite: ImportInvite[]; peopleChecked: boolean }> {
  const church = exported.church
  if (!church || church.members.length === 0) return { toInvite: [], peopleChecked: true }
  let current: Awaited<ReturnType<TeamAdder['members']>>
  try {
    current = await api.members(library.churchId as string)
  } catch {
    return { toInvite: [], peopleChecked: false }
  }
  const known = new Set(current.flatMap(member => [member.id, member.email?.toLowerCase() ?? '']))
  const toInvite: ImportInvite[] = []
  for (const member of church.members) {
    const email = member.email?.trim().toLowerCase()
    if (!email || known.has(email) || known.has(member.id)) continue
    const teams = church.teams.flatMap(team =>
      !team.archived && team.people.includes(member.id) && ids.has(team.id)
        ? [{ id: ids.get(team.id) as string, name: team.name }]
        : []
    )
    if (teams.length === 0 && fallback) teams.push(fallback)
    if (teams.length === 0) continue
    toInvite.push({
      email,
      name: member.name,
      role: member.role,
      teamIds: teams.map(team => team.id),
      teamNames: teams.map(team => team.name),
    })
  }
  return { toInvite, peopleChecked: true }
}

/**
 * Add what an export holds to the library with this id.
 * @throws if there is no such library, the person may not import into it, it has no team to put setlists in, or the teams it
 * would add could not be (they are the server's)
 */
export async function importIntoLibrary(
  id: string,
  exported: SpaceExport,
  given?: LibraryRegistry,
  chosen: string | null = getDefaultSpaceId(),
  api: TeamAdder = churchClient
): Promise<ImportResult> {
  const registry = given ?? new LibraryRegistry()
  await registry.init()
  try {
    const library = await libraryOf(registry, id)
    if (!(await mayImport(library))) throw new UserError(t('about-data-import-admin'))
    const plan = await planFor(library, exported, chosen)
    // (the teams first: if they cannot be added, nothing has been put in the library)
    const { ids, added } =
      library.kind === 'church'
        ? await teamsFor(library, exported, api)
        : { ids: new Map<string, string>(), added: [] as string[] }
    if (added.length > 0)
      await (await import('./team-memberships.ts'))
        .checkTeamMemberships({ force: true })
        .catch(() => {})
    const fallback = plan.team?.id ?? ids.values().next().value
    const db = await openLibrary(library)
    try {
      const destination =
        library.kind === 'personal'
          ? db
          : intoTeams(db, setlist => ids.get(setlist.teamId ?? '') ?? (fallback as string))
      const report = await importIntoSpace(exported, destination)
      const people =
        library.kind === 'church'
          ? await peopleToInvite(library, exported, ids, plan.team, api)
          : { toInvite: [], peopleChecked: true }
      return { ...report, teamsAdded: added, ...people }
    } finally {
      db.db?.close()
    }
  } finally {
    if (!given) registry.db?.close()
  }
}
