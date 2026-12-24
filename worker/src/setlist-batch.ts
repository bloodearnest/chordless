import type { SpaceOpResult } from '../../src/js/space-data-types.ts'
import type { Env } from './env.ts'
import { jsonResponse, Refusal, readJson } from './http.ts'
import { setlistBatch } from './personal-contract.ts'
import { changedSetlists, notifySetlistShares } from './share-notify.ts'
import { annotateRequest } from './trace.ts'

/** Validate the envelope once. A change can depend on the one before it, even in a mixed batch. */
export async function writeSetlistBatch(
  request: Request,
  env: Env,
  apply: (change: unknown) => Promise<SpaceOpResult>
) {
  const parsed = setlistBatch.safeParse(await readJson(request))
  if (!parsed.success) throw new Refusal(400, 'Invalid batch')
  const { ops } = parsed.data
  const results: SpaceOpResult[] = []
  const counts: Record<SpaceOpResult['status'], number> = {
    ok: 0,
    conflict: 0,
    missing: 0,
    forbidden: 0,
    invalid: 0,
  }
  try {
    for (const op of ops) {
      const result = await apply(op)
      counts[result.status]++
      results.push(result)
    }
  } finally {
    // A thrown write can leave fewer completed results than submitted changes.
    annotateRequest({
      'chordless.batch.total': ops.length,
      'chordless.batch.ok': counts.ok,
      'chordless.batch.conflict': counts.conflict,
      'chordless.batch.missing': counts.missing,
      'chordless.batch.forbidden': counts.forbidden,
      'chordless.batch.invalid': counts.invalid,
    })
  }
  await notifySetlistShares(env, changedSetlists(ops, results))
  return jsonResponse({ results })
}
