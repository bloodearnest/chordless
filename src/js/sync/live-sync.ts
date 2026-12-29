/**
 * Live sync (docs/LIVE_SYNC.md): while a setlist is open, the channels it needs are up. On a team
 * space's setlist that is the space's channel: when this device has sent its changes it tells the
 * others, and when another does, this one syncs at once instead of at the next tick. A setlist that
 * is shared by link has a room too: the Worker says when what it shows has changed (share-notify.ts),
 * and the recipients who are live on the link fetch it again. The channels carry no content; the sync, or the share's
 * download, is what moves it, so all of their rules (conflicts, undo, the diff toast) apply as ever.
 *
 * The rules are here with everything injected (`LiveSyncDeps`); `startLiveSync` gives them the real
 * ones. The page shows the channels' state as a dot in its header (live-sync-status.ts).
 */

import { reloadShare } from '../share/share-receiver.ts'
import { withSpace } from '../spaces/all-spaces.ts'
import { getSpaceById } from '../spaces/space.ts'
import { TeamSpacesAddedEvent } from '../spaces/team-memberships.ts'
import { atLeast } from '../spaces/team-roles.ts'
import { apiCompatibility } from './api-compatibility.ts'
import { getLive, LiveChangeEvent, type LiveState } from './live.ts'
import { LiveChannel, type LiveChannelEvents, type LiveStatus } from './live-channel.ts'
import type { Changed, Goto, Here } from './live-protocol.ts'
import { announceLiveSyncStatus, LiveFollowEvent, setLeadSender } from './live-sync-status.ts'
import { SyncPushedEvent, syncSpaceDataFor } from './space-data-runtime.ts'

/**
 * A recipient of a share fetches it this often while live, whatever the channel says: a team space has
 * the sync's minute tick as its fallback and a share has nothing else, so a "changed" that was missed
 * (the channel was down,) is found by this
 */
export const SHARE_POLL_MS = 30_000

/**
 * The channels are let go this long after the app goes out of sight (a phone in a pocket, another
 * app): a socket in the background is dropped by the system anyway, and costs the battery. Coming
 * back joins them again, and fetches once, as every connection does.
 */
export const AWAY_MS = 5 * 60_000

/** A channel this device joins while a setlist is open, and what it is for */
export type LiveTarget =
  /** The team space's: the devices of its members tell each other of changes, to sync at once */
  | {
      kind: 'team'
      key: string
      /** The space it is for: what is synced when the room says something changed */
      spaceId: string
      teamId: string
      canWrite: boolean
      church?: boolean
      /** The setlist that is open, which the room counts this device on */
      setlistId?: string
    }
  /** A share's room, as a recipient: fetch the share again when it is said to have been updated */
  | { kind: 'share-recipient'; key: string; fileId: string }

/** A team space this person may join the channel of */
export interface LiveSpace {
  /** The space this is, on this device */
  spaceId: string
  /** The space's id at the Worker */
  teamId: string
  /** Whether this person may tell the others (a reader only listens) */
  canWrite: boolean
  /** A church's team: its room is joined as the church's (`/api/teams/<team>/live`) */
  church?: boolean
  /** The user can only read the space, so nothing they edit is sent: nor is a share updated */
  readOnly: boolean
}

/** What finds the channels the live setlist needs; injected so that the rules are tested apart from the database */
export interface LiveWorld {
  live(): LiveState | null
  /** A space of this device, as its team (null if it is not a team's, or is not here) */
  space(spaceId: string): Promise<LiveSpace | null>
}

/** `/setlist/<id>` is one of the space's; `/s/<fileId>` is one received by link. Anything after is a song in it, or a link's fragment */
const OWN = /^\/setlist\/([^/#]+)/
const RECEIVED = /^\/s\/([^/#]+)/

/** The channels this device needs for what is live now: none if nothing is, or the setlist is not one that has any */
export async function liveTargets(world: LiveWorld): Promise<LiveTarget[]> {
  const live = world.live()
  if (!live) return []

  const received = RECEIVED.exec(live.url)
  if (received) {
    const fileId = decodeURIComponent(received[1])
    return [{ kind: 'share-recipient', key: `receive:${fileId}`, fileId }]
  }

  const own = OWN.exec(live.url)
  if (!own || !live.spaceId) return []
  const targets: LiveTarget[] = []
  const space = await world.space(live.spaceId)
  if (space) {
    targets.push({
      kind: 'team',
      key: `team:${space.teamId}`,
      spaceId: space.spaceId,
      teamId: space.teamId,
      canWrite: space.canWrite,
      ...(space.church ? { church: true } : {}),
      setlistId: decodeURIComponent(own[1]),
    })
  }
  return targets
}

/** What a channel is made of: one object per connection of this device */
export interface LiveChannelLike {
  readonly status: LiveStatus
  start(): void
  stop(): void
  retryNow(): void
  notify(about: { setlists: Changed[]; other: boolean }): boolean
  sendGoto(place: Goto): boolean
  sendOpen(setlist: string): boolean
}

export interface LiveSyncDeps {
  win: EventTarget
  doc: EventTarget
  /** The channels needed now */
  targets(): Promise<LiveTarget[]>
  channel(target: LiveTarget, events: LiveChannelEvents): LiveChannelLike
  /** Sync a space now */
  syncSoon(spaceId: string): Promise<void>
  /** Whether this device already has the setlist, in that space, at that version (an opaque `rev`: equal or not, never older or newer) */
  holds(spaceId: string, setlist: string, rev: number): Promise<boolean>
  /** Fetch a received share again, as it is now */
  reloadShare(fileId: string): Promise<void>
  visible(): boolean
  later(ms: number, fn: () => void): () => void
  /** Call `fn` every `ms` until the returned function is called */
  every(ms: number, fn: () => void): () => void
}

interface Joined {
  target: LiveTarget
  channel: LiveChannelLike
  /** A recipient's slow poll */
  stopPoll: (() => void) | null
  /** How many devices have the setlist open, this one too, as the room last said (0: not said yet) */
  here: number
}

export class LiveSync {
  #deps: LiveSyncDeps
  #joined = new Map<string, Joined>()
  /** Counts the refreshes, so that a slow answer about the targets does not undo a later one */
  #refreshes = 0
  /** The app has been out of sight for AWAY_MS: no channels */
  #away = false
  #cancelAway: (() => void) | null = null

  constructor(deps: LiveSyncDeps) {
    this.#deps = deps
  }

  start(): void {
    const { win, doc } = this.#deps
    apiCompatibility.addEventListener('change', this.#refresh)
    win.addEventListener(LiveChangeEvent.type, this.#refresh)
    win.addEventListener(TeamSpacesAddedEvent.type, this.#refresh)
    win.addEventListener(SyncPushedEvent.type, this.#onPushed)
    win.addEventListener('online', this.#retry)
    doc.addEventListener('visibilitychange', this.#onVisibility)
    setLeadSender(this.#lead)
    void this.#refresh()
  }

  stop(): void {
    const { win, doc } = this.#deps
    apiCompatibility.removeEventListener('change', this.#refresh)
    win.removeEventListener(LiveChangeEvent.type, this.#refresh)
    win.removeEventListener(TeamSpacesAddedEvent.type, this.#refresh)
    win.removeEventListener(SyncPushedEvent.type, this.#onPushed)
    win.removeEventListener('online', this.#retry)
    doc.removeEventListener('visibilitychange', this.#onVisibility)
    setLeadSender(null)
    this.#cancelAway?.()
    this.#refreshes++
    for (const joined of [...this.#joined.values()]) this.#leave(joined)
    this.#tell()
  }

  /** Be in the channels of what is live, and in no others */
  #refresh = async (): Promise<void> => {
    const refresh = ++this.#refreshes
    let targets: LiveTarget[]
    try {
      targets = this.#away || apiCompatibility.retired ? [] : await this.#deps.targets()
    } catch (error) {
      // (the database or the setlist could not be read: no channels, and the tick carries on)
      console.warn('[LiveSync] Could not tell what is live:', error)
      targets = []
    }
    // (a later change of mind while it was being worked out)
    if (refresh !== this.#refreshes) return

    const wanted = new Set(targets.map(target => target.key))
    for (const [key, joined] of [...this.#joined]) if (!wanted.has(key)) this.#leave(joined)
    for (const target of targets) {
      const kept = this.#joined.get(target.key)
      if (kept) {
        // (the same channel, with what changed about it: a reader made a writer, say, or another setlist opened)
        const moved =
          kept.target.kind === 'team' &&
          target.kind === 'team' &&
          kept.target.setlistId !== target.setlistId
        kept.target = target
        if (moved) {
          kept.here = 0
          this.#open(kept)
        }
        continue
      }
      this.#join(target)
    }
    this.#tell()
  }

  #join(target: LiveTarget): void {
    const joined: Joined = {
      target,
      channel: this.#deps.channel(target, {
        status: () => this.#tell(),
        changed: setlist => void this.#onChanged(joined, setlist),
        goto: place => this.#deps.win.dispatchEvent(new LiveFollowEvent(place)),
        here: here => this.#onHere(joined, here),
        // (what happened while it was down is found the same way: by fetching, and the room counts this device again)
        connected: () => {
          joined.here = 0
          this.#open(joined)
          this.#fetch(joined.target)
        },
      }),
      stopPoll: null,
      here: 0,
    }
    this.#joined.set(target.key, joined)
    if (target.kind === 'share-recipient') {
      // (as the tick is: not while the app is not on screen)
      joined.stopPoll = this.#deps.every(SHARE_POLL_MS, () => {
        if (this.#deps.visible()) this.#fetch(target)
      })
    }
    joined.channel.start()
  }

  /** Tell the room which setlist this device has open, to be counted on it */
  #open(joined: Joined): void {
    const { target } = joined
    if (target.kind === 'team' && target.setlistId) joined.channel.sendOpen(target.setlistId)
  }

  /** The room counted the devices on a setlist: it counts if it is the one open here */
  #onHere(joined: Joined, here: Here): void {
    if (joined.target.kind !== 'team' || joined.target.setlistId !== here.setlist) return
    joined.here = here.n
    this.#tell()
  }

  #leave(joined: Joined): void {
    joined.stopPoll?.()
    joined.channel.stop()
    this.#joined.delete(joined.target.key)
  }

  /** The channels' state together: up only when all are, and none when there are none */
  #tell(): void {
    const states = [...this.#joined.values()].map(({ channel }) => channel.status)
    const status: LiveStatus | null =
      states.length === 0
        ? null
        : states.every(state => state === 'connected')
          ? 'connected'
          : states.includes('connecting')
            ? 'connecting'
            : 'offline'
    const canLead = [...this.#joined.values()].some(
      ({ target }) => target.kind === 'team' && target.canWrite
    )
    // (this device is counted in what the room says)
    const others = Math.max(0, ...[...this.#joined.values()].map(({ here }) => here - 1))
    announceLiveSyncStatus(this.#deps.win, status, canLead, others)
  }

  /** A leader sends everyone to a song: through each team channel they may write to (there is one) */
  #lead = (place: Goto): boolean => {
    let sent = false
    for (const { target, channel } of this.#joined.values()) {
      if (target.kind === 'team' && target.canWrite && channel.sendGoto(place)) sent = true
    }
    return sent
  }

  /** Read what the channel is about: the space, or the share */
  #fetch(target: LiveTarget): void {
    // (a fetch that fails, or is cut off by the page being left, is not a failure of the page: the tick, or the next ring, finds it)
    const done =
      target.kind === 'team'
        ? this.#deps.syncSoon(target.spaceId)
        : this.#deps.reloadShare(target.fileId)
    done.catch(error => console.warn('[LiveSync] Could not read what changed:', error))
  }

  /** Another device says it changed something: read it now (the write is committed before it says so, so once is enough) */
  async #onChanged(joined: Joined, setlist?: Changed): Promise<void> {
    // (a setlist that is here at that version is not fetched again: it is the echo of what this device has, or of
    // what it already read. Only equal counts: a version that differs, even a lower one, is read, as a restore is)
    if (setlist && joined.target.kind === 'team') {
      const has = await this.#deps
        .holds(joined.target.spaceId, setlist.setlist, setlist.rev)
        .catch(() => false)
      if (has || !this.#joined.has(joined.target.key)) return
    }
    this.#fetch(joined.target)
  }

  /** This device's changes are in the space: tell the others, if this person may (a reader's edits stay on the device) */
  #onPushed = (event: Event): void => {
    const { teamId, written } = event as SyncPushedEvent
    for (const { target, channel } of this.#joined.values()) {
      if (target.kind === 'team' && target.canWrite && (!teamId || teamId === target.teamId))
        channel.notify(written)
    }
  }

  /** Out of sight for a while lets the channels go; in sight again joins them, or tries again now */
  #onVisibility = (): void => {
    if (this.#deps.visible()) {
      this.#cancelAway?.()
      this.#cancelAway = null
      if (this.#away) {
        this.#away = false
        void this.#refresh()
      } else this.#retry()
    } else if (!this.#cancelAway) {
      this.#cancelAway = this.#deps.later(AWAY_MS, () => {
        this.#cancelAway = null
        this.#away = true
        void this.#refresh()
      })
    }
  }

  #retry = (): void => {
    if (!this.#deps.visible()) return
    for (const { channel } of this.#joined.values()) channel.retryNow()
  }
}

/** Where a channel's room is: a church team's as the church's, a share's as the share's */
export function livePath(target: LiveTarget): string {
  if (target.kind !== 'team') return `/api/share/${encodeURIComponent(target.fileId)}/live`
  const team = encodeURIComponent(target.teamId)
  return target.church ? `/api/teams/${team}/live` : `/api/space/${team}/live`
}

/* v8 ignore start -- wiring to the real socket, clock, database and sign-in: the Playwright tests run the app */
const ownWorld: LiveWorld = {
  live: getLive,
  async space(spaceId) {
    const space = await getSpaceById(spaceId)
    // (a team is a church's: a space with no church has no room)
    if (!space?.team?.churchId) return null
    return {
      spaceId: space.id,
      teamId: space.team.id,
      canWrite: atLeast(space.team.role, 'writer') && !space.readOnly,
      church: true,
      readOnly: Boolean(space.readOnly),
    }
  },
}

function realChannel(target: LiveTarget, events: LiveChannelEvents): LiveChannel {
  const path = livePath(target)
  return new LiveChannel(
    {
      open: protocols => {
        const url = new URL(path, location.href)
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
        return new WebSocket(url, protocols)
      },
      // (a team member is known by the session cookie, which goes with the upgrade; a share's listener needs nothing)
      token: async () => null,
      later: (ms, fn) => {
        const id = setTimeout(fn, ms)
        return () => clearTimeout(id)
      },
      random: Math.random,
    },
    events
  )
}

/** Start the live channels, for the setlist that is open */
export function startLiveSync(): LiveSync {
  const sync = new LiveSync({
    win: window,
    doc: document,
    targets: () => liveTargets(ownWorld),
    channel: realChannel,
    syncSoon: spaceId => syncSpaceDataFor(spaceId, { trigger: 'live' }),
    holds: async (spaceId, setlist, rev) =>
      (await withSpace(spaceId, db => db.getSetlist(setlist)))?.version === rev,
    reloadShare,
    visible: () => document.visibilityState === 'visible',
    later: (ms, fn) => {
      const id = setTimeout(fn, ms)
      return () => clearTimeout(id)
    },
    every: (ms, fn) => {
      const id = setInterval(fn, ms)
      return () => clearInterval(id)
    },
  })
  sync.start()
  return sync
}
/* v8 ignore stop */
