/**
 * The setlist this device has open, for the live channels (docs/LIVE_SYNC.md). There is no mode to
 * enter: opening a setlist (or a share) joins its room, and leaving it leaves the room. Kept in
 * memory only, so a reload, which opens the setlist again, starts it again.
 *
 * It is the URL of the setlist (a path, and a share's key fragment), not a setlist id, because a
 * shared setlist is not in the library. Opening another setlist replaces it.
 */
export interface LiveState {
  /** Where the open setlist is: its path, and a share's fragment */
  url: string
  /** The setlist's name, to say what is open */
  title: string
  /** The space the setlist is in (its room is that space's team's); none for a share, which is not in one */
  spaceId: string | null
  startedAt: number
}

/** A setlist was opened or left (sent on window) */
export class LiveChangeEvent extends Event {
  static readonly type = 'live:change'
  /** The setlist now open, or null when none is */
  readonly live: LiveState | null
  constructor(live: LiveState | null) {
    super(LiveChangeEvent.type)
    this.live = live
  }
}

let current: LiveState | null = null

/** The open setlist, or null when none is */
export function getLive(): LiveState | null {
  return current
}

/** Whether this is the open setlist's URL (the path only: a song within it is still it) */
export function isLiveSetlist(live: LiveState | null, path: string): boolean {
  if (!live) return false
  const liveBase = live.url.split('#')[0].replace(/\/song\/\d+$/, '')
  return liveBase === path.replace(/\/song\/\d+$/, '')
}

/** A setlist is open: join its room, leaving any other's */
export function goLive(
  url: string,
  title: string,
  spaceId: string | null = null,
  now = Date.now()
): LiveState {
  // (a page that shows its setlist again, as it does when it is edited, is not a new one)
  if (current && current.url === url && current.spaceId === spaceId) return current
  current = { url, title, spaceId, startedAt: now }
  window.dispatchEvent(new LiveChangeEvent(current))
  return current
}

/** The setlist at `url` was closed: leave its room (not if another has been opened since) */
export function leaveLive(url?: string): void {
  if (!current || (url !== undefined && !isLiveSetlist(current, url.split('#')[0]))) return
  current = null
  window.dispatchEvent(new LiveChangeEvent(null))
}

declare global {
  interface GlobalEventHandlersEventMap {
    [LiveChangeEvent.type]: LiveChangeEvent
  }
}
