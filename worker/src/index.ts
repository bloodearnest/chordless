/**
 * Chordless - Cloudflare Worker
 *
 * - Exchanges auth codes for tokens, encrypts refresh tokens as JWE blobs
 * - Refreshes access tokens on-demand
 * - Serves share links' page preview tags
 * - Serves the team spaces' API, over D1 and their live rooms (Durable Objects)
 * - Answers the setlist emails forwarded to the import address
 */

/* v8 ignore start -- needs `cloudflare:email` and the Workers cache: only workerd has them (worker.node.test.ts runs it there, unmeasured) */
import { EmailMessage } from 'cloudflare:email'
import { misconfigured } from './config.ts'
import { runDaily } from './daily.ts'
import { handleEmail, type IncomingEmail } from './email.ts'
import type { Env } from './env.ts'
import { handleRequest } from './router.ts'
import { withJobSpan } from './trace.ts'

export { ShareRoom } from './share-room.ts'
export { TeamRoom } from './team-room.ts'

/**
 * The Worker's entry: what only the Worker has (the cache, `cloudflare:email`) goes in here, and
 * the rest is in the modules it calls, which tests run in Node.
 */
export default {
  fetch(request: Request, env: Env, ctx: { waitUntil(promise: Promise<unknown>): void }) {
    return misconfigured(request, env) ?? handleRequest(request, env, ctx)
  },

  /** The daily cleanup of shares that have ended, and the summaries admins asked for (wrangler.toml `[triggers]`) */
  async scheduled(_event: unknown, env: Env) {
    await runDaily(env)
  },

  /**
   * An email sent to the import address (Cloudflare Email Routing): its setlist held, and answered, under a span of ours
   * (`chordless.worker.email`) that says what the email was like and how it went (never who sent it)
   */
  async email(message: IncomingEmail, env: Env) {
    await withJobSpan(env, undefined, 'email', () =>
      handleEmail(
        message,
        (from, to, raw) => new EmailMessage(from, to, raw),
        env.APP_ORIGIN ?? 'https://chordless.app',
        { perSender: env.EMAIL_PER_SENDER, overall: env.EMAIL_OVERALL },
        env.DB
      )
    )
  },
}
/* v8 ignore stop */
