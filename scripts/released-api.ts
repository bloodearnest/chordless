/** Check what reached users as well as the PR base. Run with just released-api. */
import { execFileSync } from 'node:child_process'
import { deployedApiVersions } from '../worker/src/api.ts'
import { clientContract } from './build-hash.ts'
import { publishedVersions, type Release, releases } from './client-release.ts'

// Add a CalVer here before retaining a rollback target beyond the previous release.
// While there is one channel, its last two publications stand in for Stable and its predecessor.
const rollback: string[] = []

interface Protection {
  channels?: { beta: string; stable: string; previous: string }
  rollback?: string[]
}

function selection(args: string[]): Protection {
  if (!args.length) return { rollback }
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
  { channels, rollback = [] }: Protection,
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
    : published.slice(0, 2)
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

export function protectedReleases(args: string[]) {
  return protectedClients(publishedVersions(), releases(), selection(args), deployedApiVersions)
}

if (process.argv[1] === import.meta.filename) {
  const targets = protectedReleases(process.argv.slice(2))
  const checked = new Set<string>()
  for (const { version, apiMajor } of targets) {
    // A retry may first succeed at a different commit from the reservation.
    const ref = 'refs/tags/published/' + version
    const snapshot = execFileSync('git', ['rev-parse', '--verify', ref + ':docs/openapi.json'], {
      encoding: 'utf8',
    }).trim()
    console.error(`Protecting client ${version} (API v${apiMajor})`)
    if (checked.has(snapshot)) continue
    console.log(ref)
    checked.add(snapshot)
  }
}
