/**
 * Whether the specification of a commit is of an API that was let go on purpose (`LET_GO`, released-api.ts), which the one here is not held
 * to: `just openapi-compat` asks. Exits 0 if it is. Usage: node scripts/openapi-major.ts <commit>
 */
import { execFileSync } from 'node:child_process'
import { LET_GO } from './released-api.ts'

/** The major that a specification's business addresses say: `/api/v2/…`, but for v1's, which have none */
export function majorOf({ paths }: { paths: Record<string, unknown> }): number {
  const majors = Object.keys(paths).map(path => /^\/api\/v(\d+)\//.exec(path)?.[1])
  return Number(majors.find(Boolean) ?? 1)
}

if (process.argv[1] === import.meta.filename) {
  const spec = execFileSync('git', ['show', `${process.argv[2]}:docs/openapi.json`], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  const major = majorOf(JSON.parse(spec))
  if (!LET_GO.includes(major)) process.exit(1)
  console.log(`Not compared: that commit has API v${major}, which was let go on purpose`)
}
