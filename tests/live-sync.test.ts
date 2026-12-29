import { expect } from '@open-wc/testing'
import { TeamSpacesAddedEvent } from '../src/js/spaces/team-memberships.ts'
import { apiCompatibility } from '../src/js/sync/api-compatibility.ts'
import { LiveChangeEvent, type LiveState } from '../src/js/sync/live.ts'
import type { LiveChannelEvents, LiveStatus } from '../src/js/sync/live-channel.ts'
import type { Changed } from '../src/js/sync/live-protocol.ts'
import {
  AWAY_MS,
  type LiveChannelLike,
  type LiveSpace,
  LiveSync,
  type LiveTarget,
  type LiveWorld,
  livePath,
  liveTargets,
  SHARE_POLL_MS,
} from '../src/js/sync/live-sync.ts'
import {
  getLiveSyncCanLead,
  getLiveSyncOthers,
  getLiveSyncStatus,
  LiveFollowEvent,
  LiveSyncStatusEvent,
  leadFollowers,
} from '../src/js/sync/live-sync-status.ts'
import { SyncPushedEvent } from '../src/js/sync/space-data-runtime.ts'

const { describe, it } = window

const live = (url: string, spaceId: string | null = 'space-1'): LiveState => ({
  url,
  title: 'Sunday',
  spaceId,
  startedAt: 0,
})
const team = (over: Partial<LiveSpace> = {}): LiveSpace => ({
  spaceId: 'space-1',
  teamId: 'team-1',
  canWrite: true,
  readOnly: false,
  ...over,
})
const kinds = (targets: LiveTarget[]) => targets.map(target => target.key)

/** Where the channels come from: what is live, and the space in use */
function world(over: Partial<LiveWorld> = {}) {
  const w: LiveWorld = {
    live: () => live('/setlist/abc'),
    space: async () => team(),
    ...over,
  }
  return { w }
}

describe('Which channels a device needs', () => {
  it('is none when nothing is live', async () => {
    expect(await liveTargets(world({ live: () => null }).w)).to.deep.equal([])
  })

  it('is the team space’s when the live setlist is one of its own', async () => {
    const targets = await liveTargets(world().w)
    expect(targets).to.deep.equal([
      {
        kind: 'team',
        key: 'team:team-1',
        spaceId: 'space-1',
        teamId: 'team-1',
        canWrite: true,
        setlistId: 'abc',
      },
    ])
  })

  it("is a church's team's room, joined as the church's", async () => {
    const [target] = await liveTargets(world({ space: async () => team({ church: true }) }).w)
    expect(target).to.deep.equal({
      kind: 'team',
      key: 'team:team-1',
      spaceId: 'space-1',
      teamId: 'team-1',
      canWrite: true,
      church: true,
      setlistId: 'abc',
    })
    expect(livePath(target)).to.equal('/api/teams/team-1/live')
  })

  it("joins a Drive team's room and a share's at their own paths", () => {
    expect(
      livePath({
        kind: 'team',
        key: 'team:t 1',
        spaceId: 's',
        teamId: 't 1',
        canWrite: false,
      })
    ).to.equal('/api/space/t%201/live')
    expect(livePath({ kind: 'share-recipient', key: 'receive:f', fileId: 'f' })).to.equal(
      '/api/share/f/live'
    )
  })

  it('asks for the space the setlist is in, not the one the app was last in', async () => {
    const asked: string[] = []
    const targets = await liveTargets(
      world({
        live: () => live('/setlist/abc', 'space-9'),
        space: async spaceId => {
          asked.push(spaceId)
          return team({ spaceId, teamId: 'team-9' })
        },
      }).w
    )
    expect(asked).to.deep.equal(['space-9'])
    expect(targets).to.deep.equal([
      {
        kind: 'team',
        key: 'team:team-9',
        spaceId: 'space-9',
        teamId: 'team-9',
        canWrite: true,
        setlistId: 'abc',
      },
    ])
  })

  it('is none for an own setlist that is not known to be in a space', async () => {
    expect(await liveTargets(world({ live: () => live('/setlist/abc', null) }).w)).to.deep.equal([])
  })

  it('is none for an own setlist in a space that is not a team’s, with no share', async () => {
    expect(await liveTargets(world({ space: async () => null }).w)).to.deep.equal([])
  })

  it('knows a song in the setlist, or a path that is not a setlist’s', async () => {
    for (const url of ['/setlist/abc/song/2', '/setlist/abc#x']) {
      expect(kinds(await liveTargets(world({ live: () => live(url) }).w)), url).to.deep.equal([
        'team:team-1',
      ])
    }
    expect(await liveTargets(world({ live: () => live('/account') }).w)).to.deep.equal([])
  })

  it('is the share’s room, as a listener, for a setlist received by link, and not the team’s', async () => {
    const targets = await liveTargets(
      world({ live: () => live('/s/file%20id12345/song/1#key=abc') }).w
    )
    expect(targets).to.deep.equal([
      { kind: 'share-recipient', key: 'receive:file id12345', fileId: 'file id12345' },
    ])
  })
})

/** A channel the test drives */
class FakeChannel implements LiveChannelLike {
  status: LiveStatus = 'offline'
  started = false
  stopped = false
  retries = 0
  notified = 0
  gotos: { setlist: string; song: number }[] = []
  opened: string[] = []
  about: { setlists: Changed[]; other: boolean }[] = []
  target: LiveTarget
  events: LiveChannelEvents
  constructor(target: LiveTarget, events: LiveChannelEvents) {
    this.target = target
    this.events = events
  }
  start() {
    this.started = true
  }
  stop() {
    this.stopped = true
  }
  retryNow() {
    this.retries++
  }
  sendOpen(setlist: string) {
    this.opened.push(setlist)
    return true
  }
  sendGoto(place: { setlist: string; song: number }) {
    this.gotos.push(place)
    return true
  }
  notify(about: { setlists: Changed[]; other: boolean }) {
    this.about.push(about)
    this.notified++
    return true
  }
}

const teamTarget = (over: Partial<Extract<LiveTarget, { kind: 'team' }>> = {}): LiveTarget => ({
  kind: 'team',
  spaceId: 'space-1',
  key: 'team:team-1',
  teamId: 'team-1',
  canWrite: true,
  ...over,
})
const recipient: LiveTarget = { kind: 'share-recipient', key: 'receive:f2', fileId: 'f2' }

/** A manager on a world the test controls */
function rig(initial: LiveTarget[] = [teamTarget()]) {
  const win = new EventTarget()
  const doc = new EventTarget()
  const state = {
    targets: initial,
    visible: true,
    syncs: 0,
    /** The spaces synced, in order */
    synced: [] as string[],
    /** `setlist@rev` this device already has */
    held: new Set<string>(),
    reloads: [] as string[],
    channels: [] as FakeChannel[],
    timers: [] as { ms: number; fn: () => void; cancelled: boolean }[],
    polls: [] as { ms: number; fn: () => void; stopped: boolean }[],
    statuses: [] as (LiveStatus | null)[],
  }
  win.addEventListener(LiveSyncStatusEvent.type, event =>
    state.statuses.push((event as LiveSyncStatusEvent).status)
  )
  const sync = new LiveSync({
    win,
    doc,
    targets: async () => state.targets,
    channel: (target, events) => {
      const channel = new FakeChannel(target, events)
      state.channels.push(channel)
      return channel
    },
    syncSoon: async spaceId => {
      state.synced.push(spaceId)
      state.syncs++
    },
    holds: async (spaceId, setlist, rev) => state.held.has(`${spaceId}/${setlist}@${rev}`),
    reloadShare: async fileId => {
      state.reloads.push(fileId)
    },
    visible: () => state.visible,
    later: (ms, fn) => {
      const timer = { ms, fn, cancelled: false }
      state.timers.push(timer)
      return () => {
        timer.cancelled = true
      }
    },
    every: (ms, fn) => {
      const poll = { ms, fn, stopped: false }
      state.polls.push(poll)
      return () => {
        poll.stopped = true
      }
    },
  })
  const settle = () => new Promise(resolve => setTimeout(resolve, 0))
  const channel = (index = state.channels.length - 1) => state.channels[index]
  return { sync, state, win, doc, settle, channel }
}

describe('Live sync', () => {
  it('stops live retries and share polling while retired and rejoins after rollback', async () => {
    const { sync, state, win, settle } = rig([teamTarget(), recipient])
    sync.start()
    try {
      await settle()
      apiCompatibility.setRetired(true)
      win.dispatchEvent(new Event('online'))
      await settle()
      expect(state.channels).to.have.length(2)
      expect(state.channels.every(channel => channel.stopped && !channel.retries)).to.equal(true)
      expect(state.polls[0].stopped).to.equal(true)
      apiCompatibility.setRetired(false)
      await settle()
      expect(state.channels).to.have.length(4)
      expect(state.channels.slice(2).every(channel => channel.started)).to.equal(true)
    } finally {
      sync.stop()
      apiCompatibility.setRetired(false)
    }
  })

  it('joins the channels of what is live', async () => {
    const { sync, state, settle } = rig([teamTarget(), recipient])
    sync.start()
    await settle()
    expect(state.channels.map(channel => channel.target.key)).to.deep.equal([
      'team:team-1',
      'receive:f2',
    ])
    expect(state.channels.every(channel => channel.started)).to.equal(true)
    sync.stop()
  })

  it('joins nothing when nothing is live', async () => {
    const { sync, state, settle } = rig([])
    sync.start()
    await settle()
    expect(state.channels).to.have.length(0)
    sync.stop()
  })

  it('joins when the device goes live, and leaves when it stops', async () => {
    const { sync, state, win, settle, channel } = rig([])
    sync.start()
    await settle()
    state.targets = [teamTarget()]
    win.dispatchEvent(new LiveChangeEvent(null))
    await settle()
    expect(channel().started).to.equal(true)

    state.targets = []
    win.dispatchEvent(new LiveChangeEvent(null))
    await settle()
    expect(channel().stopped).to.equal(true)
    sync.stop()
  })

  it('carries on when the fetch it asked for fails, with a warning and no unhandled rejection', async () => {
    const r = rig([recipient])
    const made: FakeChannel[] = []
    const failing = new LiveSync({
      win: r.win,
      doc: r.doc,
      targets: async () => [recipient],
      channel: (target, events) => {
        made.push(new FakeChannel(target, events))
        return made[0]
      },
      syncSoon: async () => {},
      holds: async () => false,
      reloadShare: async () => {
        throw new Error('Load failed')
      },
      visible: () => true,
      later: () => () => {},
      every: () => () => {},
    })
    const warned: unknown[][] = []
    const warn = console.warn
    console.warn = (...args) => warned.push(args)
    const unhandled: Event[] = []
    const listener = (event: Event) => unhandled.push(event)
    window.addEventListener('unhandledrejection', listener)
    try {
      failing.start()
      await r.settle()
      // (the channel came up: what was missed is fetched)
      made[0].events.connected()
      await r.settle()
      await r.settle()
      expect(unhandled).to.have.length(0)
    } finally {
      window.removeEventListener('unhandledrejection', listener)
      console.warn = warn
      failing.stop()
    }
    expect(warned).to.have.length(1)
  })

  describe('when the app goes out of sight', () => {
    const hide = (r: ReturnType<typeof rig>) => {
      r.state.visible = false
      r.doc.dispatchEvent(new Event('visibilitychange'))
    }
    const show = (r: ReturnType<typeof rig>) => {
      r.state.visible = true
      r.doc.dispatchEvent(new Event('visibilitychange'))
    }

    it('keeps the channels for a while, then lets them go, and joins them again on return', async () => {
      const r = rig()
      r.sync.start()
      await r.settle()
      hide(r)
      const away = r.state.timers.find(timer => timer.ms === AWAY_MS)
      expect(away, 'a timer for it').to.not.equal(undefined)
      expect(r.channel().stopped).to.equal(false)

      away?.fn()
      await r.settle()
      expect(r.channel().stopped).to.equal(true)
      expect(getLiveSyncStatus()).to.equal(null)

      show(r)
      await r.settle()
      expect(r.state.channels).to.have.length(2)
      expect(r.channel().started).to.equal(true)
      r.sync.stop()
    })

    it('keeps them when it comes back before then, and tries a dropped one again', async () => {
      const r = rig()
      r.sync.start()
      await r.settle()
      hide(r)
      const away = r.state.timers.find(timer => timer.ms === AWAY_MS)
      show(r)
      expect(away?.cancelled).to.equal(true)
      expect(r.channel().retries).to.equal(1)
      expect(r.channel().stopped).to.equal(false)
      r.sync.stop()
    })

    it('does not try a dropped channel again when the network is back but the app is out of sight', async () => {
      const r = rig()
      r.sync.start()
      await r.settle()
      r.state.visible = false
      r.win.dispatchEvent(new Event('online'))
      expect(r.channel().retries).to.equal(0)
      r.sync.stop()
    })

    it('does not start a second wait when it goes out of sight again meanwhile', async () => {
      const r = rig()
      r.sync.start()
      await r.settle()
      hide(r)
      hide(r)
      expect(r.state.timers.filter(timer => timer.ms === AWAY_MS)).to.have.length(1)
      r.sync.stop()
    })
  })

  it('moves to the channels of another team when one is added, and stays when it is the same', async () => {
    const { sync, state, win, settle } = rig()
    sync.start()
    await settle()
    win.dispatchEvent(new TeamSpacesAddedEvent([]))
    await settle()
    expect(state.channels, 'the same space').to.have.length(1)

    state.targets = [teamTarget({ key: 'team:team-2', teamId: 'team-2' })]
    win.dispatchEvent(new TeamSpacesAddedEvent([]))
    await settle()
    expect(state.channels.map(channel => channel.target.key)).to.deep.equal([
      'team:team-1',
      'team:team-2',
    ])
    expect(state.channels[0].stopped).to.equal(true)
    sync.stop()
  })

  it('keeps a channel it is in when the person’s role changes, and goes by the new one', async () => {
    const { sync, state, win, settle } = rig([teamTarget({ canWrite: false })])
    sync.start()
    await settle()
    state.targets = [teamTarget({ canWrite: true })]
    win.dispatchEvent(new TeamSpacesAddedEvent([]))
    await settle()
    expect(state.channels).to.have.length(1)
    win.dispatchEvent(new SyncPushedEvent())
    expect(state.channels[0].notified).to.equal(1)
    sync.stop()
  })

  it('announces a D1 push only to the Team whose records were sent', async () => {
    const { sync, state, win, settle } = rig([
      teamTarget({ key: 'team:first', teamId: 'first' }),
      teamTarget({ key: 'team:second', teamId: 'second' }),
    ])
    sync.start()
    await settle()
    win.dispatchEvent(new SyncPushedEvent('second'))
    expect(state.channels[0].notified).to.equal(0)
    expect(state.channels[1].notified).to.equal(1)
    sync.stop()
  })

  describe('in a team space', () => {
    it('does not fetch a setlist it already has at the version the others say, and does when it does not', async () => {
      const { sync, state, settle, channel } = rig([teamTarget()])
      sync.start()
      await settle()
      const before = state.syncs
      state.held.add('space-1/abc@4')
      channel().events.changed({ setlist: 'abc', rev: 4 })
      await settle()
      expect(state.syncs, 'held: the echo of what it has').to.equal(before)

      // (a version that differs is read, a lower one too: a restore goes back)
      channel().events.changed({ setlist: 'abc', rev: 3 })
      await settle()
      expect(state.syncs).to.equal(before + 1)
      sync.stop()
    })

    it('syncs the space the room is for, not another, and looks for the setlist in it', async () => {
      const { sync, state, settle, channel } = rig([teamTarget({ spaceId: 'space-7' })])
      sync.start()
      await settle()
      state.held.add('space-1/abc@4')
      channel().events.changed({ setlist: 'abc', rev: 4 })
      await settle()
      expect(state.synced, 'held in another space only').to.deep.equal(['space-7'])
      state.held.add('space-7/abc@5')
      channel().events.changed({ setlist: 'abc', rev: 5 })
      await settle()
      expect(state.synced, 'held in its own').to.deep.equal(['space-7'])
      sync.stop()
    })

    it('fetches on a plain "changed", whatever it holds', async () => {
      const { sync, state, settle, channel } = rig([teamTarget()])
      sync.start()
      await settle()
      const before = state.syncs
      state.held.add('space-1/abc@4')
      channel().events.changed()
      await settle()
      expect(state.syncs).to.equal(before + 1)
      sync.stop()
    })

    it('tells the others what it sent: the setlists with their versions, and whether anything else', async () => {
      const { sync, state, win, settle } = rig([teamTarget()])
      sync.start()
      await settle()
      const written = { setlists: [{ setlist: 'abc', rev: 2 }], other: false }
      win.dispatchEvent(new SyncPushedEvent('team-1', written))
      expect(state.channels[0].about).to.deep.equal([written])
      sync.stop()
    })

    it('syncs once when another device says it changed something, with no second look', async () => {
      const { sync, state, settle, channel } = rig()
      sync.start()
      await settle()

      channel().events.changed()
      expect(state.syncs).to.equal(1)
      expect(state.timers.filter(timer => timer.ms !== AWAY_MS)).to.have.length(0)
      sync.stop()
    })

    it('syncs for each of a burst of words, and sets no timers', async () => {
      const { sync, state, settle, channel } = rig()
      sync.start()
      await settle()
      channel().events.changed()
      channel().events.changed()
      channel().events.changed()
      expect(state.syncs).to.equal(3)
      expect(state.timers).to.have.length(0)
      sync.stop()
    })

    it('syncs when the channel comes up, to catch up on what it missed', async () => {
      const { sync, state, settle, channel } = rig()
      sync.start()
      await settle()
      channel().events.connected()
      expect(state.syncs).to.equal(1)
      sync.stop()
    })

    it('tells the others when its changes are in the space, if the person may write', async () => {
      const writer = rig()
      writer.sync.start()
      await writer.settle()
      writer.win.dispatchEvent(new SyncPushedEvent())
      expect(writer.channel().notified).to.equal(1)
      writer.sync.stop()

      const reader = rig([teamTarget({ canWrite: false })])
      reader.sync.start()
      await reader.settle()
      reader.win.dispatchEvent(new SyncPushedEvent())
      expect(reader.channel().notified, 'a reader only listens').to.equal(0)
      reader.sync.stop()
    })
  })

  describe('with a share', () => {
    it('fetches the share again when told it changed, and when it comes up', async () => {
      const { sync, state, settle, channel } = rig([recipient])
      sync.start()
      await settle()

      channel().events.connected()
      expect(state.reloads).to.deep.equal(['f2'])
      channel().events.changed()
      expect(state.reloads).to.deep.equal(['f2', 'f2'])
      expect(state.syncs, 'a share is not the space').to.equal(0)
      sync.stop()
    })

    it('fetches the share every 30 s while live, as the tick does for a space, whatever the channel says', async () => {
      const { sync, state, settle } = rig([recipient])
      sync.start()
      await settle()
      expect(state.polls.map(poll => poll.ms)).to.deep.equal([SHARE_POLL_MS])
      expect(SHARE_POLL_MS).to.equal(30_000)

      state.polls[0].fn()
      state.polls[0].fn()
      expect(state.reloads).to.deep.equal(['f2', 'f2'])
      expect(state.channels[0].status, 'the channel was never up').to.equal('offline')
      sync.stop()
    })

    it('does not fetch on the poll while the app is not on screen, and stops when live ends', async () => {
      const { sync, state, win, settle } = rig([recipient])
      sync.start()
      await settle()

      state.visible = false
      state.polls[0].fn()
      expect(state.reloads).to.deep.equal([])

      state.visible = true
      state.targets = []
      win.dispatchEvent(new LiveChangeEvent(null))
      await settle()
      expect(state.polls[0].stopped).to.equal(true)
      sync.stop()
    })

    it('has no poll for a team space: the sync’s tick is its fallback', async () => {
      const { sync, state, settle } = rig([teamTarget()])
      sync.start()
      await settle()
      expect(state.polls).to.have.length(0)
      sync.stop()
    })

    it('does not tell the others from a recipient’s device: they only listen', async () => {
      const { sync, win, settle, state } = rig([recipient])
      sync.start()
      await settle()
      win.dispatchEvent(new SyncPushedEvent())
      expect(state.channels[0].notified).to.equal(0)
      sync.stop()
    })
  })

  it('tries the channels again when the device is back online or the app is shown', async () => {
    const { sync, state, win, doc, settle, channel } = rig()
    sync.start()
    await settle()
    win.dispatchEvent(new Event('online'))
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(channel().retries).to.equal(2)

    state.visible = false
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(channel().retries, 'not while hidden').to.equal(2)
    sync.stop()
  })

  describe('the state shown', () => {
    it('is up only when every channel is, and none when there are none', async () => {
      const { sync, state, win, settle } = rig([teamTarget(), recipient])
      sync.start()
      await settle()
      const [first, second] = state.channels
      first.status = 'connected'
      first.events.status('connected')
      second.status = 'connecting'
      second.events.status('connecting')
      expect(getLiveSyncStatus()).to.equal('connecting')

      second.status = 'offline'
      second.events.status('offline')
      expect(getLiveSyncStatus(), 'one is down').to.equal('offline')

      second.status = 'connected'
      second.events.status('connected')
      expect(getLiveSyncStatus()).to.equal('connected')

      state.targets = []
      win.dispatchEvent(new LiveChangeEvent(null))
      await settle()
      expect(getLiveSyncStatus()).to.equal(null)
      expect(state.statuses.at(-1)).to.equal(null)
      sync.stop()
    })
  })

  it('goes by the last change of mind when what is live is slow to be worked out', async () => {
    const { sync, state, win, settle } = rig()
    sync.start()
    await settle()
    state.channels.length = 0
    state.targets = [teamTarget({ key: 'team:team-9', teamId: 'team-9' })]
    win.dispatchEvent(new TeamSpacesAddedEvent([]))
    state.targets = []
    win.dispatchEvent(new LiveChangeEvent(null))
    await settle()
    expect(state.channels, 'it was left before the first answer came').to.have.length(0)
    sync.stop()
  })

  it('carries on with no channels when it cannot tell what is live', async () => {
    const win = new EventTarget()
    const sync = new LiveSync({
      win,
      doc: new EventTarget(),
      targets: async () => {
        throw new Error('database closed')
      },
      channel: () => {
        throw new Error('no channel wanted')
      },
      syncSoon: async () => {},
      holds: async () => false,
      reloadShare: async () => {},
      visible: () => true,
      later: () => () => {},
      every: () => () => {},
    })
    const warn = console.warn
    console.warn = () => {}
    try {
      sync.start()
      await new Promise(resolve => setTimeout(resolve, 0))
    } finally {
      console.warn = warn
    }
    sync.stop()
  })

  it('stops listening when stopped', async () => {
    const { sync, state, win, settle } = rig([])
    sync.start()
    await settle()
    sync.stop()
    state.targets = [teamTarget()]
    win.dispatchEvent(new LiveChangeEvent(null))
    await settle()
    expect(state.channels).to.have.length(0)
  })
})

describe('A leader moving everyone to a song', () => {
  it('sends through the channel of a writer, and not of a reader', async () => {
    const writer = rig([teamTarget()])
    writer.sync.start()
    await writer.settle()
    writer.state.channels[0].status = 'connected'
    writer.state.channels[0].events.status('connected')
    expect(getLiveSyncCanLead()).to.equal(true)
    expect(leadFollowers({ setlist: 'abc', song: 1 })).to.equal(true)
    expect(writer.state.channels[0].gotos).to.deep.equal([{ setlist: 'abc', song: 1 }])
    writer.sync.stop()
    expect(leadFollowers({ setlist: 'abc', song: 1 })).to.equal(false)

    const reader = rig([teamTarget({ canWrite: false })])
    reader.sync.start()
    await reader.settle()
    reader.state.channels[0].status = 'connected'
    reader.state.channels[0].events.status('connected')
    expect(getLiveSyncCanLead()).to.equal(false)
    expect(leadFollowers({ setlist: 'abc', song: 1 })).to.equal(false)
    reader.sync.stop()
  })

  it('tells the page when another device leads', async () => {
    const r = rig([teamTarget({ canWrite: false })])
    const seen: unknown[] = []
    r.win.addEventListener(LiveFollowEvent.type, event =>
      seen.push((event as LiveFollowEvent).place)
    )
    r.sync.start()
    await r.settle()
    r.state.channels[0].events.goto({ setlist: 'abc', song: 4 })
    expect(seen).to.deep.equal([{ setlist: 'abc', song: 4 }])
    r.sync.stop()
  })
})

describe('Counting the devices that have the setlist open', () => {
  const connect = async (target = teamTarget({ setlistId: 'abc' })) => {
    const r = rig([target])
    r.sync.start()
    await r.settle()
    const channel = r.state.channels[0]
    channel.status = 'connected'
    channel.events.status('connected')
    return { ...r, channel }
  }

  it('says which setlist is open when the channel comes up', async () => {
    const r = await connect()
    r.channel.events.connected()
    expect(r.channel.opened).to.deep.equal(['abc'])
    r.sync.stop()
  })

  it('says the new setlist when another is opened in the same space, and forgets the old count', async () => {
    const r = await connect()
    r.channel.events.here({ setlist: 'abc', n: 3 })
    expect(getLiveSyncOthers()).to.equal(2)
    r.state.targets = [teamTarget({ setlistId: 'def' })]
    r.win.dispatchEvent(new LiveChangeEvent(live('/setlist/def')))
    await r.settle()
    expect(r.channel.opened).to.deep.equal(['def'])
    expect(getLiveSyncOthers()).to.equal(0)
    r.sync.stop()
  })

  it('counts the others, not this device, and only for the setlist that is open', async () => {
    const r = await connect()
    r.channel.events.here({ setlist: 'abc', n: 1 })
    expect(getLiveSyncOthers()).to.equal(0)
    r.channel.events.here({ setlist: 'other', n: 5 })
    expect(getLiveSyncOthers()).to.equal(0)
    r.channel.events.here({ setlist: 'abc', n: 4 })
    expect(getLiveSyncOthers()).to.equal(3)
    r.sync.stop()
  })

  it('counts none while the channel is down, and starts again when it is back', async () => {
    const r = await connect()
    r.channel.events.here({ setlist: 'abc', n: 4 })
    r.channel.status = 'offline'
    r.channel.events.status('offline')
    expect(getLiveSyncOthers()).to.equal(0)
    r.channel.status = 'connected'
    r.channel.events.connected()
    r.channel.events.status('connected')
    expect(getLiveSyncOthers(), 'until the room says').to.equal(0)
    r.sync.stop()
  })
})
