/**
 * What the Worker does once a day (`wrangler.toml [triggers]`): the cleanup of shares that have ended, the address of an old invitation taken out of the history, and the summaries admins asked for
 * (docs/LIBRARY_HISTORY.md, slice 4). A cron has no request to carry a trace, so the run is a span of its own (`chordless.worker.daily`):
 * its errors and how many summaries were sent and failed are there in Honeycomb. One of the two failing does not stop the other.
 */
import { runActivityDigests } from './activity-digest.ts'
import type { Env } from './env.ts'
import { blankOldInviteAddresses } from './library-activity.ts'
import { removeEndedShares } from './shares.ts'
import type { TelemetryDeps } from './telemetry.ts'
import { annotateRequest, recordError, withJobSpan } from './trace.ts'

export async function runDaily(env: Env, deps?: TelemetryDeps): Promise<void> {
  await withJobSpan(env, deps, 'daily', async () => {
    const failures: unknown[] = []
    try {
      if (env.DB) annotateRequest({ 'chordless.shares.removed': await removeEndedShares(env.DB) })
    } catch (error) {
      recordError(error)
      failures.push(error)
    }
    try {
      // (an invited address is kept in the history for a month, and then taken out)
      if (env.DB)
        annotateRequest({ 'chordless.invites.blanked': await blankOldInviteAddresses(env.DB) })
    } catch (error) {
      recordError(error)
      failures.push(error)
    }
    try {
      const { sent, failed } = await runActivityDigests(env)
      annotateRequest({ 'chordless.digest.sent': sent, 'chordless.digest.failed': failed })
    } catch (error) {
      recordError(error)
      failures.push(error)
    }
    // (the run fails, so that the cron is seen to have failed, after both were tried)
    if (failures.length) throw failures[0]
  })
}
