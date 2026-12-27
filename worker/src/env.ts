import type { D1Db } from './d1.ts'
import type { RateLimit } from './email.ts'
import type { GoogleEnv } from './google-auth.ts'
import type { LiveSockets } from './team-state.ts'

/** The worker's bindings, variables and secrets (see wrangler.toml) */
/** What `EMAIL.send` takes (the part of Cloudflare's builder used here) */
export interface EmailMessage {
  to: string
  from: { email: string; name: string }
  replyTo?: string
  subject: string
  text: string
}

/** The part of an R2 bucket the song, PDF and pad routes use */
export interface SongBucket {
  get(key: string): Promise<{
    size?: number
    text(): Promise<string>
    arrayBuffer(): Promise<ArrayBuffer>
    /** The object as it arrives (a pad is streamed to the device, not held) */
    body: ReadableStream<Uint8Array>
    /** What was kept with it when it was put */
    customMetadata?: Record<string, string>
  } | null>
  /** The objects under a prefix, in key order */
  list(options: { prefix: string; limit?: number; cursor?: string }): Promise<{
    objects: { key: string; size: number; uploaded?: Date }[]
    /** There are more: ask again with the cursor */
    truncated?: boolean
    cursor?: string
  }>
  put(
    key: string,
    value: string | ArrayBuffer | Blob,
    options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }
  ): Promise<{ size: number } | null | undefined>
  delete(keys: string[]): Promise<void>
}

export interface Env extends GoogleEnv {
  /** Private object storage for church and personal library song bundles and source PDFs. */
  SONG_BUCKET?: SongBucket
  /**
   * The live rooms of team spaces, one per space, named by the space's id (team-room.ts): they hold
   * the sockets of the devices that are live, and nothing else. Unset in tests that do not touch them
   */
  TEAM_ROOM?: {
    idFromName(name: string): unknown
    get(id: unknown): LiveSockets
  }
  /** The live rooms of shares, one per share file, named by its id (share-room.ts): unset in tests that do not touch them */
  SHARE_ROOM?: {
    idFromName(name: string): unknown
    get(id: unknown): { fetch(request: Request): Response | Promise<Response> }
  }
  /**
   * D1 (wrangler.toml `[[d1_databases]]`, migrations/): the team spaces and the register of teams
   * (team-state.ts). Unset in tests that do not touch team spaces
   */
  DB?: D1Db
  ASSETS: { fetch(request: Request): Promise<Response> }
  /** Set only in [env.dev]: serve the component playgrounds */
  DEV_PAGES?: string
  /** Used when the client sends no redirect_uri */
  GOOGLE_REDIRECT_URI?: string
  /** Limits on the emails answered (wrangler.toml [[ratelimits]]): unset in tests and dev */
  EMAIL_PER_SENDER?: RateLimit
  EMAIL_OVERALL?: RateLimit
  /** Limit on the page's telemetry, by sender address (wrangler.toml [[ratelimits]]): unset in tests and dev */
  TELEMETRY?: RateLimit
  /** Limit on making a setlist's PDF, by account (wrangler.toml [[ratelimits]]): unset in tests and dev */
  PRINT_PDF?: RateLimit
  /** A headless browser the Worker drives (wrangler.toml `[browser]`, Cloudflare Browser Rendering): unset in tests and dev */
  BROWSER?: unknown
  /** Limit on looking an invite up before signing in, by sender address (wrangler.toml [[ratelimits]]): unset in tests and dev */
  INVITE_LOOKUP?: RateLimit
  /** Sends the sign-in code (wrangler.toml `[[send_email]]`: Cloudflare Email Sending, from mail.chordless.app); unset in tests and dev */
  EMAIL?: { send(message: EmailMessage): Promise<{ messageId: string }> }
  /** Limit on asking for sign-in codes, by sender address (wrangler.toml [[ratelimits]]): unset in tests and dev */
  EMAIL_LOGIN?: RateLimit
  /** The same for all senders together: addresses that do not exist bounce, and many bounces get a sending domain blocked */
  EMAIL_LOGIN_OVERALL?: RateLimit
  /** Where the page's traces go: an OTLP/HTTP traces endpoint (docs/OBSERVABILITY.md); a variable, not a secret */
  OTLP_ENDPOINT?: string
  /** The headers to send with them, `name=value,name=value` (Honeycomb: `x-honeycomb-team=<ingest key>`). Without it, the page's traces are taken and dropped */
  OTLP_HEADERS?: string
  /** The running version of the Worker (wrangler.toml `[version_metadata]`): on its own spans; unset in tests */
  CF_VERSION_METADATA?: { id: string }
  /** The address links in email replies point to; chordless.app when unset */
  APP_ORIGIN?: string
  /** Base64, 32 random bytes: the key the Chordless session's access tokens are signed with (session-tokens.ts) */
  SESSION_SIGNING_KEY: string
}
