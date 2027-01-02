/** Check what reached users as well as the PR base. Run with just released-api. */
import { execFileSync } from 'node:child_process'
import { deployedApiVersions } from '../worker/src/api.ts'
import { clientContract } from './build-hash.ts'
import { publishedVersions, type Release, releases } from './client-release.ts'

// Add a CalVer here before retaining a rollback target beyond the previous release.
// While there is one channel, its last two publications stand in for Stable and its predecessor.
const rollback: string[] = []

/**
 * The API majors that were let go in the release that replaced them, so that no published client of one is protected. Only ever by the owner's
 * word: v1 on 2027-01-01, when nobody else used the app, for the names of v2 (a device on v1 is told to update, and keeps its edits until then).
 */
export const LET_GO: readonly number[] = [1]

interface Protection {
  channels?: { beta: string; stable: string; previous: string }
  rollback?: string[]
  letGo?: readonly number[]
}

function selection(args: string[]): Protection {
  if (!args.length) return { rollback, letGo: LET_GO }
  const [beta, stable, previous, ...extra] = args
  if (!beta || !stable || !previous)
    throw new Error('Supply published versions for Beta, Stable and previous Stable')
  console.error(`Checking Beta ${beta}, Stable ${stable}, previous Stable ${previous}`)
  return { channels: { beta, stable, previous }, rollback: [...rollback, ...extra] }
}

function checkSchema(label: string, schema: Release['indexedDB']) {
  if (
    !Number.isSafeInteger(schema?.version) ||
    !Number.isSafeInteger(schema.oldestUpgradable) ||
    schema.oldestUpgradable < 1 ||
    schema.oldestUpgradable > schema.version
  )
    throw new Error(`${label} has an invalid local IndexedDB database schema range`)
}

export function protectedClients(
  published: string[],
  records: Release[],
  { channels, rollback = [], letGo = [] }: Protection,
  policy: typeof deployedApiVersions,
  candidate = clientContract()
) {
  if (!published.length)
    throw new Error(
      'Missing published client history. Fetch release tags before checking compatibility.'
    )
  const requireSupport = (label: string, major: number) => {
    if (!policy.supported.includes(major) || policy.retired.includes(major)) {
      throw new Error(`${label} needs API v${major}, which the candidate Worker does not support`)
    }
  }
  requireSupport('Candidate client', candidate.apiMajor)
  checkSchema('Candidate client', candidate.indexedDB)
  const byVersion = new Map(records.map(record => [record.version, record]))
  // A device may have pending edits long after its API retires. Keep every
  // published upgrade path, including the oldest schema each client supported.
  const history = new Map<string, Release>()
  for (const version of published) {
    const record = byVersion.get(version)
    if (!record) throw new Error(`Missing published client record for ${version}`)
    const schema = record.indexedDB
    checkSchema(`Client ${version}`, schema)
    if (
      candidate.indexedDB.version < schema.version ||
      candidate.indexedDB.oldestUpgradable > schema.oldestUpgradable
    )
      throw new Error(
        `Candidate local IndexedDB database range v${candidate.indexedDB.oldestUpgradable}–v${candidate.indexedDB.version} excludes part of client ${version}’s v${schema.oldestUpgradable}–v${schema.version}. Keep the upgrade path and roll forward.`
      )
    history.set(version, record)
  }
  const active = channels
    ? [channels.beta, channels.stable, channels.previous]
    : published
        .filter(version => !letGo.includes(history.get(version)?.apiMajor as number))
        .slice(0, 2)
  const targets = new Set([...active, ...rollback])
  const publishedRecord = (version: string) => {
    const record = history.get(version)
    if (!record) throw new Error(`Missing published client record for ${version}`)
    return record
  }
  if (channels) {
    const stable = publishedRecord(channels.stable)
    const previous = publishedRecord(channels.previous)
    if (stable.buildId === previous.buildId)
      throw new Error('Supply the previous distinct Stable build, even after a repeat promotion')
    const { version, oldestUpgradable } = stable.indexedDB
    if (previous.indexedDB.version > version || previous.indexedDB.version < oldestUpgradable)
      throw new Error(
        `Stable ${stable.version} cannot open the local IndexedDB database from ${previous.version}`
      )
  }
  return Array.from(targets, version => {
    const record = publishedRecord(version)
    requireSupport(`Client ${version}`, record.apiMajor)
    return record
  })
}

/** For how long a device may go without an update and still be tested with: `just released-sync` */
const WINDOW_DAYS = 14

/**
 * The last version published on each day of the two weeks up to the newest: people update when they choose, and with a dozen releases a day the
 * last two are a few hours. Counted from the newest publication, so that the same commit always tests the same ones
 */
export function oneADay(published: string[], days = WINDOW_DAYS): string[] {
  const dayOf = (version: string) => version.split('.').slice(0, 3).join('-')
  const numberOf = (version: string) => Number(version.split('.')[3])
  const last = new Map<string, string>()
  for (const version of published) {
    const held = last.get(dayOf(version))
    if (!held || numberOf(version) > numberOf(held)) last.set(dayOf(version), version)
  }
  const newestFirst = [...last].sort(([a], [b]) => (a < b ? 1 : -1))
  const newest = newestFirst[0]?.[0]
  if (!newest) return []
  const age = (day: string) => (Date.parse(newest) - Date.parse(day)) / (24 * 60 * 60 * 1000)
  return newestFirst.filter(([day]) => age(day) < days).map(([, version]) => version)
}

/** The published versions, but those of an API that was let go */
function keptVersions(): string[] {
  const majors = new Map(releases().map(({ version, apiMajor }) => [version, apiMajor]))
  return publishedVersions().filter(version => !LET_GO.includes(majors.get(version) as number))
}

/** The versions that data is sent through: those protected, and one a day of the last two weeks */
export const syncedReleases = (args: string[]): string[] => [
  ...new Set([
    ...protectedReleases(args).map(({ version }) => version),
    ...oneADay(keptVersions()),
  ]),
]

export function protectedReleases(args: string[]) {
  return protectedClients(publishedVersions(), releases(), selection(args), deployedApiVersions)
}

if (process.argv[1] === import.meta.filename) {
  const targets = protectedReleases(process.argv.slice(2))
  if (!targets.length) console.error('No published client has this API yet: none to protect')
  const checked = new Set<string>()
  for (const { version, apiMajor } of targets) {
    // A retry may first succeed at a different commit from the reservation.
    const ref = `refs/tags/published/${version}`
    const snapshot = execFileSync('git', ['rev-parse', '--verify', `${ref}:docs/openapi.json`], {
      encoding: 'utf8',
    }).trim()
    console.error(`Protecting client ${version} (API v${apiMajor})`)
    if (checked.has(snapshot)) continue
    console.log(ref)
    checked.add(snapshot)
  }
}
