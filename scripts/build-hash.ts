// A hash of everything a deploy ships (dist/), so CI can skip a deploy that would change nothing
// (docs/CI.md). It is written to dist/client/version.json, which the Worker serves as /version.json:
// the deploy compares it with the live site's, so what is compared is what is running.
// The build is reproducible; the one thing in it that is not is wrangler.json's paths to the config
// (they name the checkout), which are left out. Usage: node scripts/build-hash.ts [dist]
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { CLIENT_API_VERSION, DB_VERSION, OLDEST_UPGRADABLE } from '../src/js/release-versions.ts'

const VERSION_FILE = 'client/version.json'
const MACHINE_KEYS = ['configPath', 'userConfigPath']

const filesIn = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true })
    .flatMap(entry =>
      entry.isDirectory() ? filesIn(join(dir, entry.name)) : [join(dir, entry.name)]
    )
    .sort()

const contentOf = (path: string): Buffer => {
  const bytes = readFileSync(path)
  if (!path.endsWith('wrangler.json')) return bytes
  const config = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>
  for (const key of MACHINE_KEYS) delete config[key]
  return Buffer.from(JSON.stringify(config))
}

// A Worker-only deploy must not create a new client release. Include the contract
// in both identities, even if a change to it leaves the bundle bytes untouched.
export function clientContract() {
  return {
    apiMajor: CLIENT_API_VERSION,
    indexedDB: { version: DB_VERSION, oldestUpgradable: OLDEST_UPGRADABLE },
  }
}

export function buildManifest(dist: string) {
  const contract = clientContract()
  const clientHash = createHash('sha256').update(JSON.stringify(contract)).update('\0')
  const hash = createHash('sha256')
  for (const path of filesIn(dist)) {
    const name = relative(dist, path).split('\\').join('/')
    if (name === VERSION_FILE) continue
    const bytes = contentOf(path)
    hash.update(`${name}\0`).update(bytes).update('\0')
    if (name.startsWith('client/')) clientHash.update(`${name}\0`).update(bytes).update('\0')
  }
  const client = { buildId: clientHash.digest('hex'), ...contract }
  return { hash: hash.update(JSON.stringify(client)).digest('hex'), client }
}

export function verifyBuild(dist: string, expectedHash: string) {
  const manifest = buildManifest(dist)
  if (manifest.hash !== expectedHash)
    throw new Error(`Build hash mismatch: expected ${expectedHash}, got ${manifest.hash}`)
  // version.json is excluded from its own hash. Check it independently, before stamping.
  const recorded = JSON.parse(readFileSync(join(dist, VERSION_FILE), 'utf8'))
  if (!isDeepStrictEqual(recorded, manifest))
    throw new Error('version.json does not match the build')
}

if (process.argv[1] === import.meta.filename) {
  if (process.argv[2] === '--verify') {
    verifyBuild(process.argv[4] ?? 'dist', process.argv[3])
  } else {
    const dist = process.argv[2] ?? 'dist'
    const manifest = buildManifest(dist)
    writeFileSync(join(dist, VERSION_FILE), `${JSON.stringify(manifest)}\n`)
    console.log(manifest.hash)
  }
}
