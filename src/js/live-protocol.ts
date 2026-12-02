/**
 * What the page and the Worker say to each other on the live channel (docs/LIVE_SYNC.md). No content:
 * "changed" (a device has sent changes to the space, so sync now), which may say which setlist and the
 * version it was written at (an opaque `rev`, so a device that already has it need not fetch), and a
 * ping that keeps the socket honest. The Worker relays nothing else.
 */

/** The subprotocol the page asks for; the ID token rides as a second one (a browser cannot set `Authorization` on a WebSocket) */
export const LIVE_PROTOCOL = 'chordless'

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

/** Where a leader has everyone go: a place in the setlist (an opaque position, never a song's title or key) */
export interface Goto {
  setlist: string
  /** Position in the setlist, counted from 0 */
  song: number
}

/** The frame that says "everyone to this song of the setlist" */
export function gotoFrame({ setlist, song }: Goto): string {
  return JSON.stringify({ type: 'goto', setlist, song })
}

/** What a "goto" frame is, or null for anything else (as `parseChanged`: only the one way of writing it is accepted) */
export function parseGoto(data: unknown): Goto | null {
  if (typeof data !== 'string' || data.length > 200) return null
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const { type, setlist, song, ...rest } = value as Record<string, unknown>
  if (type !== 'goto' || Object.keys(rest).length > 0) return null
  if (typeof setlist !== 'string' || !SETLIST_ID.test(setlist)) return null
  if (typeof song !== 'number' || !Number.isSafeInteger(song) || song < 0 || song > 999) return null
  const frame = { setlist, song }
  return gotoFrame(frame) === data ? frame : null
}

/** Sent by a device when it opens a setlist, so the room can count the devices that have it open */
export function openFrame(setlist: string): string {
  return JSON.stringify({ type: 'open', setlist })
}

/** The setlist an "open" frame names, or null for anything else */
export function parseOpen(data: unknown): string | null {
  if (typeof data !== 'string' || data.length > 200) return null
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const { type, setlist, ...rest } = value as Record<string, unknown>
  if (type !== 'open' || Object.keys(rest).length > 0) return null
  if (typeof setlist !== 'string' || !SETLIST_ID.test(setlist)) return null
  return openFrame(setlist) === data ? setlist : null
}

/** How many devices (this one too) have a setlist open, as the room counts them */
export interface Here {
  setlist: string
  n: number
}

/** The frame the room sends the devices that have a setlist open when their number changes */
export function hereFrame({ setlist, n }: Here): string {
  return JSON.stringify({ type: 'here', setlist, n })
}

/** What a "here" frame says, or null for anything else */
export function parseHere(data: unknown): Here | null {
  if (typeof data !== 'string' || data.length > 200) return null
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const { type, setlist, n, ...rest } = value as Record<string, unknown>
  if (type !== 'here' || Object.keys(rest).length > 0) return null
  if (typeof setlist !== 'string' || !SETLIST_ID.test(setlist)) return null
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1 || n > 9999) return null
  const frame = { setlist, n }
  return hereFrame(frame) === data ? frame : null
}

/** Sent now and then by the page; the Durable Object answers `PONG` without waking (hibernation) */
export const PING = 'ping'
export const PONG = 'pong'
