/**
 * What the pages show of the live channel (docs/LIVE_SYNC.md): a dot in the setlist header. Apart from
 * live-sync.ts, which needs the sync and the sign-in, so that a page need not load them to listen.
 */
import type { LiveStatus } from './live-channel.ts'
import type { Goto } from './live-protocol.ts'

/** The live channel's state changed (sent on window); null when this device is not live on a team space */
export class LiveSyncStatusEvent extends Event {
  static readonly type = 'live-sync:status'
  readonly status: LiveStatus | null
  /** This device is connected, and may send others to a song */
  readonly canLead: boolean
  /** How many other devices have this setlist open (0 when not known, or not connected) */
  readonly others: number
  constructor(status: LiveStatus | null, canLead = false, others = 0) {
    super(LiveSyncStatusEvent.type)
    this.status = status
    this.canLead = canLead
    this.others = others
  }
}

/** A leader sent everyone to a song (sent on window): the page showing that setlist goes there */
export class LiveFollowEvent extends Event {
  static readonly type = 'live-sync:follow'
  readonly place: Goto
  constructor(place: Goto) {
    super(LiveFollowEvent.type)
    this.place = place
  }
}

declare global {
  interface WindowEventMap {
    [LiveSyncStatusEvent.type]: LiveSyncStatusEvent
    [LiveFollowEvent.type]: LiveFollowEvent
  }
}

let current: LiveStatus | null = null
let currentCanLead = false
let currentOthers = 0
let sender: ((place: Goto) => boolean) | null = null

/** The live channel's state now, for a page made after it changed; null when there is none */
export function getLiveSyncStatus(): LiveStatus | null {
  return current
}

/** Whether this device is connected and may send the others to a song (a writer on a team's setlist) */
export function getLiveSyncCanLead(): boolean {
  return currentCanLead
}

/** How many other devices have the open setlist open: 0 unless connected */
export function getLiveSyncOthers(): number {
  return currentOthers
}

/** Record the live channel's state, and tell the pages */
export function announceLiveSyncStatus(
  win: EventTarget,
  status: LiveStatus | null,
  canLead = false,
  others = 0
): void {
  current = status
  currentCanLead = status === 'connected' && canLead
  currentOthers = status === 'connected' ? others : 0
  win.dispatchEvent(new LiveSyncStatusEvent(status, currentCanLead, currentOthers))
}

/** Live sync says how to send everyone to a song (null: it is stopped) */
export function setLeadSender(send: ((place: Goto) => boolean) | null): void {
  sender = send
}

/** Send everyone who has this setlist open to a song of it; false if this device cannot (not connected, or not a writer) */
export function leadFollowers(place: Goto): boolean {
  return sender?.(place) ?? false
}
