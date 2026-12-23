/** Check what reached users as well as the PR base. Run with just released-api. */
import { execFileSync } from 'node:child_process'
import { CLIENT_API_VERSION } from '../src/js/release-versions.ts'
import { deployedApiVersions } from '../worker/src/api.ts'
import { publishedVersions, type Release, releases } from './client-release.ts'

// Add a CalVer here before retaining a rollback target beyond the previous release.
// While there is one channel, its last two publications stand in for Stable and its predecessor.
const rollback: string[] = []

export function protectedClients(
  published: string[],
  records: Release[],
  extra: string[],
  policy: typeof deployedApiVersions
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
  requireSupport('Candidate client', CLIENT_API_VERSION)
  const byVersion = new Map(records.map(record => [record.version, record]))
  const targets = new Set([...published.slice(0, 2), ...extra])
  return Array.from(targets, version => {
    const record = byVersion.get(version)
    if (!record || !published.includes(version))
      throw new Error(`Missing published client record for ${version}`)
    requireSupport(`Client ${version}`, record.apiMajor)
    return record
  })
}

export function protectedReleases() {
  return protectedClients(publishedVersions(), releases(), rollback, deployedApiVersions)
}

if (process.argv[1] === import.meta.filename) {
  const targets = protectedReleases()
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
