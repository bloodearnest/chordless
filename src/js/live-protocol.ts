/**
 * What the page and the Worker say to each other on the live channel (docs/LIVE_SYNC.md). No content:
 * "changed" (a device has sent changes to the space, so sync now), which may say which setlist and the
 * version it was written at (an opaque `rev`, so a device that already has it need not fetch), and a
 * ping that keeps the socket honest. The Worker relays nothing else.
 */

/** The subprotocol the page asks for; the ID token rides as a second one (a browser cannot set `Authorization` on a WebSocket) */
export const LIVE_PROTOCOL = 'chordless'

/**
 * After a "changed" the update is fetched at once, and again after each of these (ms), for a change
 * that was not there yet. A share's new version is readable 0.5 to 0.7 s after its upload (40 updates
 * against the real Drive, `just test-live-share`; the 95th percentile 0.71 s), and the recipient is told
 * when the upload is done, so the first fetch usually has it: the rest are for a slow day, and for the
 * team space, whose feed lagged about 5 s when measured once. A fetch that finds nothing new costs
 * little: a share's is a 304 and Drive is asked once at a time per file, a sync is a few requests.
 */
export const FOLLOW_UPS_MS = [1500, 3000, 4500, 6000]

/** Sent by a device that has just sent its changes to the space, and relayed to the others */
export const CHANGED = '{"type":"changed"}'

/** What a "changed" may say: a setlist, and the version of it the sender's write made */
export interface Changed {
  setlist: string
  rev: number
}

/** The frame that says a setlist is now at `rev` */
export function changedFrame({ setlist, rev }: Changed): string {
  return JSON.stringify({ type: 'changed', setlist, rev })
}

/** A setlist's id: a ULID, or a share's or a test's, which are plain words */
const SETLIST_ID = /^[\w-]{1,64}$/

/**
 * What a frame is: `CHANGED` (something changed: sync), a setlist's version, or null for anything else.
 * Nothing but these shapes is accepted, whoever sent it, so nothing else can travel the channel.
 */
export function parseChanged(data: unknown): Changed | 'plain' | null {
  if (data === CHANGED) return 'plain'
  if (typeof data !== 'string' || data.length > 200) return null
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const { type, setlist, rev, ...rest } = value as Record<string, unknown>
  if (type !== 'changed' || Object.keys(rest).length > 0) return null
  if (typeof setlist !== 'string' || !SETLIST_ID.test(setlist)) return null
  if (typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 1) return null
  const frame = { setlist, rev }
  // (the one way to write it: a frame is its own text, so what is relayed is what was checked)
  return changedFrame(frame) === data ? frame : null
}

/** Sent now and then by the page; the Durable Object answers `PONG` without waking (hibernation) */
export const PING = 'ping'
export const PONG = 'pong'
