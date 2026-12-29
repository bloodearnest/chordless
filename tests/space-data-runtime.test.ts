import { expect } from '@open-wc/testing'
import { type DataChange, DataChangeEvent } from '../src/js/data-changes.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import { TeamSpacesAddedEvent } from '../src/js/spaces/team-memberships.ts'
import { songsChangedHere, syncLibrarySongs } from '../src/js/sync/library-song-sync.ts'
import {
  BackgroundSyncFailures,
  isNetworkFailure,
  NETWORK_FAILURES_BEFORE_TOAST,
  NETWORK_FAILURES_SPAN_MS,
  SpaceDataAutoSync,
  type SyncTrigger,
} from '../src/js/sync/space-data-runtime.ts'
import { SpaceOutboxChangedEvent } from '../src/js/sync/space-data-store.ts'
import { waitUntil } from './test-helpers.ts'

const { describe, it } = window

/** What the sync was told to run, once the spaces to sync have been listed */
const listed = () => new Promise(resolve => setTimeout(resolve, 0))

describe('space-data automatic delivery', () => {
  it('schedules a shared setlist edit using the owning team’s local space id', async () => {
    const owner = await createSpace('Remote team')
    const teamId = 'team-for-shared-edit'
    const events = new EventTarget()
    const sent: string[] = []
    const sync = new SpaceDataAutoSync({
      win: events,
      doc: new EventTarget(),
      visible: () => false,
      spaces: async () => [],
      run: id => sent.push(id),
      every: () => () => {},
    })
    try {
      await updateSpace(owner.id, { team: { id: teamId, role: 'writer' } })
      sync.start()
      events.dispatchEvent(new SpaceOutboxChangedEvent('source-space', teamId))
      await waitUntil(() => sent.length > 0)
      expect(sent).to.deep.equal([owner.id])
    } finally {
      sync.stop()
      await deleteSpace(owner.id)
    }
  })

  it('refreshes every space when the app resumes', async () => {
    const win = new EventTarget()
    const doc = new EventTarget()
    const sent: string[] = []
    const auto = new SpaceDataAutoSync({
      win,
      doc,
      visible: () => true,
      spaces: async () => ['current', 'other'],
      run: id => sent.push(id),
      every: () => () => {},
    })
    auto.start()
    await Promise.resolve()
    expect(sent).to.deep.equal(['current', 'other'])
    auto.stop()
  })
  it('says what started each sync: the app opening, an edit, the timer, coming back, the network', async () => {
    const win = new EventTarget()
    const doc = new EventTarget()
    const started: string[] = []
    let tick = () => {}
    const auto = new SpaceDataAutoSync({
      win,
      doc,
      spaces: async () => ['current'],
      visible: () => true,
      run: (id: string, trigger: SyncTrigger) => started.push(`${id}:${trigger}`),
      every: fn => {
        tick = fn
        return () => {}
      },
    })
    auto.start()
    await listed()
    win.dispatchEvent(new SpaceOutboxChangedEvent('other'))
    tick()
    await listed()
    doc.dispatchEvent(new Event('visibilitychange'))
    await listed()
    win.dispatchEvent(new Event('online'))
    await listed()
    win.dispatchEvent(new TeamSpacesAddedEvent([]))
    await listed()
    expect(started).to.deep.equal([
      'current:resume',
      'other:edit',
      'current:tick',
      'current:resume',
      'current:online',
      'current:other',
    ])
    auto.stop()
  })
  it('sends committed edits immediately, including another space and another tab, without a debounce', async () => {
    const win = new EventTarget()
    const doc = new EventTarget()
    const sent: string[] = []
    let tick = () => {}
    let visible = true
    let spaces: string[] = ['current']
    let stopped = false
    const auto = new SpaceDataAutoSync({
      win,
      doc,
      spaces: async () => spaces,
      visible: () => visible,
      run: id => sent.push(id),
      every: fn => {
        tick = fn
        return () => {
          stopped = true
        }
      },
    })
    auto.start()
    await listed()
    expect(sent).to.deep.equal(['current'])
    win.dispatchEvent(new SpaceOutboxChangedEvent('other'))
    expect(sent).to.deep.equal(['current', 'other'])
    const change: DataChange = {
      spaceId: 'another',
      kind: 'setlist',
      ids: ['service'],
      origin: 'local',
      remote: true,
    }
    win.dispatchEvent(new DataChangeEvent(change))
    expect(sent.at(-1)).to.equal('another')
    const before = sent.length
    win.dispatchEvent(new DataChangeEvent({ ...change, origin: 'sync' }))
    win.dispatchEvent(new DataChangeEvent({ ...change, kind: 'chart' }))
    win.dispatchEvent(new DataChangeEvent({ ...change, kind: 'score' }))
    expect(sent.length).to.equal(before + 2)
    const afterLocalChanges = sent.length
    visible = false
    tick()
    doc.dispatchEvent(new Event('visibilitychange'))
    await listed()
    expect(sent.length).to.equal(afterLocalChanges)
    win.dispatchEvent(new Event('online'))
    await listed()
    expect(sent.at(-1)).to.equal('current')
    visible = true
    tick()
    doc.dispatchEvent(new Event('visibilitychange'))
    spaces = []
    tick()
    await listed()
    auto.stop()
    expect(stopped).to.equal(true)
    const after = sent.length
    win.dispatchEvent(new SpaceOutboxChangedEvent('stopped'))
    expect(sent.length).to.equal(after)
  })

  it("makes the next sync compare a library's songs after a song, chart or lead sheet is written here, and only then", async () => {
    const win = new EventTarget()
    const auto = new SpaceDataAutoSync({
      win,
      doc: new EventTarget(),
      spaces: async () => [],
      visible: () => false,
      run: () => {},
      every: () => () => {},
    })
    auto.start()
    const asked: (string | null)[] = []
    const db = { getAllSongs: async () => [] } as unknown as ChordlessDB
    const connection = {
      origin: location.origin,
      async fetch(_input: RequestInfo | URL, init?: RequestInit) {
        const tag = new Headers(init?.headers).get('If-None-Match')
        asked.push(tag)
        if (tag === '"v1"') return new Response(null, { status: 304, headers: { ETag: '"v1"' } })
        return Response.json({ songs: [] }, { headers: { ETag: '"v1"' } })
      },
    }
    const sync = () => syncLibrarySongs('runtime-team', db, connection)
    songsChangedHere()
    await sync()
    const change: DataChange = {
      spaceId: 'space',
      kind: 'chart',
      ids: ['chart'],
      origin: 'sync',
      remote: false,
    }
    // This tab already accounts for its own downloads. A setlist edit leaves the songs alone.
    win.dispatchEvent(new DataChangeEvent(change))
    win.dispatchEvent(new DataChangeEvent({ ...change, kind: 'setlist', origin: 'local' }))
    await sync()
    expect(asked).to.deep.equal([null, '"v1"'])
    // Another tab can replace a chart shared by multiple songs without this page seeing the download.
    win.dispatchEvent(new DataChangeEvent({ ...change, remote: true }))
    await sync()
    expect(asked.at(-1)).to.equal(null)
    for (const kind of ['song', 'chart', 'score'] as const) {
      win.dispatchEvent(new DataChangeEvent({ ...change, kind, origin: 'local' }))
      await sync()
      expect(asked.at(-1), kind).to.equal(null)
      await sync()
      expect(asked.at(-1), kind).to.equal('"v1"')
    }
    auto.stop()
  })
})

describe('which background sync failures are told', () => {
  const unreachable = () => new TypeError('Failed to fetch')

  it('knows a request that did not reach the server, in each browser', () => {
    for (const message of [
      'Failed to fetch',
      'Load failed',
      'NetworkError when attempting to fetch resource.',
    ])
      expect(isNetworkFailure(new TypeError(message)), message).to.equal(true)
    // (a call that was given up after too long: fetch-in-time.ts)
    expect(isNetworkFailure(new DOMException('No answer', 'TimeoutError'))).to.equal(true)
    expect(isNetworkFailure(new DOMException('Stopped', 'AbortError'))).to.equal(false)
    expect(isNetworkFailure(new Error('Failed to fetch'))).to.equal(false)
    expect(isNetworkFailure(new TypeError('x is not a function'))).to.equal(false)
  })

  it('tells of an unreachable server only when it keeps happening for a while, and once', () => {
    let now = 0
    const failures = new BackgroundSyncFailures(() => now)
    for (let i = 1; i < NETWORK_FAILURES_BEFORE_TOAST; i++)
      expect(failures.failed('a', unreachable())).to.equal(null)
    // (many failures in a moment, as a page waking up on a phone has: not yet)
    expect(failures.failed('a', unreachable())).to.equal(null)
    now = NETWORK_FAILURES_SPAN_MS
    expect(failures.failed('a', unreachable())).to.equal('Failed to fetch')
    expect(failures.failed('a', unreachable())).to.equal(null)
  })

  it('starts counting again after a sync works', () => {
    const failures = new BackgroundSyncFailures()
    failures.failed('a', unreachable())
    failures.failed('a', unreachable())
    failures.succeeded('a')
    expect(failures.failed('a', unreachable())).to.equal(null)
    expect(failures.failed('a', unreachable())).to.equal(null)
  })

  it('counts each space on its own', () => {
    const failures = new BackgroundSyncFailures()
    failures.failed('a', unreachable())
    failures.failed('a', unreachable())
    expect(failures.failed('b', unreachable())).to.equal(null)
  })

  it('tells of any other failure at once, and again only for a different reason', () => {
    const failures = new BackgroundSyncFailures()
    expect(failures.failed('a', new Error('Invalid space write response'))).to.equal(
      'Invalid space write response'
    )
    expect(failures.failed('a', new Error('Invalid space write response'))).to.equal(null)
    expect(failures.failed('a', new Error('Something else'))).to.equal('Something else')
    failures.succeeded('a')
    expect(failures.failed('a', new Error('Something else'))).to.equal('Something else')
  })
})
