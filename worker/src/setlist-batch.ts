import type { SpaceOpResult } from '../../src/js/space-data-types.ts'
import type { Env } from './env.ts'
import { jsonResponse, Refusal, readJson } from './http.ts'
import { setlistBatch } from './personal-contract.ts'
import { changedSetlists, notifySetlistShares } from './share-notify.ts'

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
  for (const op of ops) results.push(await apply(op))
  await notifySetlistShares(env, changedSetlists(ops, results))
  return jsonResponse({ results })
}
