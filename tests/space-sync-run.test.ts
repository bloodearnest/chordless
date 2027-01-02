/**
 * The sync of a whole space as the app runs it (`syncSpaceDataFor`, `startSpaceDataSync`): its songs, its setlists, and what the person keeps
 * for themselves. Everything is real (the sign-in, the space, IndexedDB, Web Locks, the toasts) but the network, which is the fakes of the
 * server that are checked against the Worker's own handlers. What each part of a sync does is tested where it is (docs/TESTING.md); this is how
 * they are put together, and what is said when one of them fails.
 */
import { expect } from '@open-wc/testing'
import { LostLibraryChoiceEvent } from '../src/components/lost-library-dialog.ts'
import { deleteBlob, storeBlob } from '../src/js/account/auth-db.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import type { Setlist, Space } from '../src/js/data-types.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { createSong } from '../src/js/library/song-add.ts'
import { overwriteSong } from '../src/js/library/song-change.ts'
import { withSpace } from '../src/js/spaces/all-spaces.ts'
import { forgetLost, handleLostLibrary } from '../src/js/spaces/lost-library.ts'
import {
  createSpace,
  deleteSpace,
  getSpaceById,
  listSpaces,
  updateSpace,
} from '../src/js/spaces/space.ts'
import { ServerHasDataError } from '../src/js/spaces/space-move.ts'
import { apiCompatibility } from '../src/js/sync/api-compatibility.ts'
import { forgetSync, lastSyncOf } from '../src/js/sync/last-sync.ts'
import { LibrarySongSyncConflict, songsChangedHere } from '../src/js/sync/library-song-sync.ts'
import {
  backgroundSyncsDone,
  hasUnsentChanges,
  moveSpaceToServerNow,
  SyncPushedEvent,
  startSpaceDataSync,
  syncSpaceDataFor,
} from '../src/js/sync/space-data-runtime.ts'
import type { SpaceOp } from '../src/js/sync/space-data-types.ts'
import { makeEntry, makeSetlist } from './builders.ts'
import { FakeLibrary } from './library-server-fake.ts'
import { must } from './must.ts'
import { FakeOverlays } from './overlay-server-fake.ts'
import { FakeServer, initialSetlist } from './space-server-fake.ts'
import { clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const CHART = '{title: Song}\n{key: G}\n\n[G]Holy'

describe('the sync of a space', function () {
  // (each syncs a whole space, several times, over real databases: docs/TESTING.md)
  this.timeout(20_000)
  let fetchWas: typeof window.fetch
  let library: FakeLibrary
  let setlists: FakeServer
  let overlays: FakeOverlays
  /** Each request made, as `GET /api/...` */
  let asked: string[]
  /** What answers a request in place of the server: null leaves it to the server */
  let instead: (request: string) => Response | Error | null
  let spaces: string[]
  let stop: (() => void) | undefined

  const json = (status: number, body: unknown, etag?: string) =>
    new Response(status === 304 ? null : JSON.stringify(body), {
      status,
      headers: {
        'Content-Type': 'application/json',
        'X-Chordless-Account': 'ann',
        ...(etag ? { ETag: etag } : {}),
      },
    })

  beforeEach(async () => {
    library = new FakeLibrary()
    setlists = new FakeServer()
    overlays = new FakeOverlays()
    asked = []
    spaces = []
    instead = () => null
    fetchWas = window.fetch
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href)
      const method = init?.method ?? 'GET'
      if (!url.pathname.startsWith('/api/')) return fetchWas(input, init)
      const request = `${method} ${url.pathname}`
      asked.push(request)
      const given = instead(request)
      if (given instanceof Error) throw given
      if (given) return given
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
      const ifNoneMatch = new Headers(init?.headers).get('If-None-Match')
      if (request === 'PUT /api/v2/account/library') return json(200, { libraryId: 'lib1' })
      if (url.pathname === '/api/v2/account/overlays') {
        const answer = await overlays.handle(method, url.pathname, ifNoneMatch, body)
        return json(answer.status, answer.body, answer.etag)
      }
      if (/^\/api\/v2\/(account\/setlists|teams\/[^/]+\/data)$/.test(url.pathname)) {
        const all = url.searchParams.get('all') === '1'
        const answer = setlists.read({ all, etag: ifNoneMatch })
        return 'unchanged' in answer ? json(304, null) : json(200, answer.data, answer.etag)
      }
      if (/^\/api\/v2\/(account\/setlists|teams\/[^/]+)\/batch$/.test(url.pathname))
        return json(200, { results: setlists.write((body as { ops: SpaceOp[] }).ops) })
      return library.fetch(url, init)
    }
    await storeBlob('', { user: { sub: 'ann', name: 'Ann' } as never })
    songsChangedHere()
  })

  afterEach(async () => {
    stop?.()
    stop = undefined
    // (an edit may be on its way to a sync, through the list of spaces: the syncs that this test started are over, or they would go on in the
    // next one's, and say there what became of them)
    for (let round = 0; round < 3; round++) {
      await listSpaces()
      await backgroundSyncsDone()
    }
    // (nothing waits to be sent for the next test's sake)
    instead = () => null
    for (const id of spaces) if (hasUnsentChanges()) await syncSpaceDataFor(id).catch(() => {})
    for (const id of spaces) await deleteSpace(id)
    window.fetch = fetchWas
    await deleteBlob()
    forgetLost()
    clearToasts()
    apiCompatibility.setRetired(false)
    setRouter(null)
  })

  async function space(fields: Partial<Space>): Promise<string> {
    const { id } = await createSpace(`Sync ${crypto.randomUUID().slice(0, 8)}`)
    spaces.push(id)
    await updateSpace(id, fields)
    return id
  }
  /** (it has synced: from then on what is changed in it waits to be sent) */
  async function personal() {
    const id = await space({ server: { libraryId: 'lib1', movedAt: '2026-12-01T00:00:00Z' } })
    await syncSpaceDataFor(id)
    forgetSync(id)
    asked = []
    return id
  }
  const church = () =>
    space({
      team: { id: 'team-1', role: 'writer', churchId: crypto.randomUUID(), followed: true },
    } as Partial<Space>)

  const inSpace = <T>(id: string, work: (db: ChordlessDB) => Promise<T>) => withSpace(id, work)
  /** A song of the space, and a setlist that plays it (the song sync is told of it, as the app does: `SpaceDataAutoSync`) */
  const add = (id: string) =>
    inSpace(id, async db => {
      const song = await createSong(CHART, {}, db)
      const setlist = makeSetlist({
        id: `setlist-${crypto.randomUUID()}`,
        songs: [makeEntry({ songId: song.id, songUuid: song.uuid, key: 'G' })],
      })
      await db.addSetlist(setlist)
      songsChangedHere()
      return { song, setlist }
    })
  const setlistsOf = (id: string): Promise<Setlist[]> => inSpace(id, db => db.getAllSetlists())
  /** The app's own sync, listening: its first round is over once `asked` is quiet */
  const start = () => {
    stop = startSpaceDataSync()
  }

  /** A song changed here and in the library, so that it waits for a choice */
  async function clash(id: string, uuid: string) {
    await inSpace(id, db => overwriteSong(uuid, `${CHART} here`, db))
    const there = must(library.songs.get(uuid))
    library.songs.set(uuid, {
      ...there,
      version: there.version + 1,
      contentHash: 'another',
      bundle: { ...there.bundle, chordpro: `${CHART} there` },
    })
    songsChangedHere()
  }

  it('recognises the account on the first song index before the setlist read', async () => {
    const id = await church()
    instead = request =>
      request === 'GET /api/v2/teams/team-1/library/songs' ? json(200, { songs: [] }) : null
    await syncSpaceDataFor(id)
    expect(asked).to.include('GET /api/v2/teams/team-1/data')
  })

  for (const [name, make, songs, data] of [
    ['Personal space', personal, '/api/v2/libraries/lib1/songs', '/api/v2/account/setlists'],
    ['church team', church, '/api/v2/teams/team-1/library/songs', '/api/v2/teams/team-1/data'],
  ] as const)
    it(`sends the songs and then the setlists of a ${name}, takes what others made, and notes when`, async () => {
      const id = await make()
      const { song, setlist } = await add(id)
      setlists.setlists.set('theirs', initialSetlist('theirs'))
      expect(lastSyncOf(id)).to.equal(null)
      await syncSpaceDataFor(id, { all: true, trigger: 'manual' })

      expect([...library.songs.keys()]).to.deep.equal([song.uuid])
      expect([...setlists.setlists.keys()].sort()).to.deep.equal([setlist.id, 'theirs'].sort())
      expect((await setlistsOf(id)).map(each => each.id).sort()).to.deep.equal(
        [setlist.id, 'theirs'].sort()
      )
      expect(asked.indexOf(`GET ${songs}`)).to.be.greaterThan(-1)
      expect(asked.indexOf(`GET ${data}`)).to.be.greaterThan(asked.indexOf(`GET ${songs}`))
      expect(asked).to.include('GET /api/v2/account/overlays')
      expect(lastSyncOf(id)).to.be.a('string')
    })

  it('tells a team’s live room which setlists were sent, and nobody of a Personal space’s', async () => {
    const pushed: SyncPushedEvent[] = []
    const heard = (event: SyncPushedEvent) => pushed.push(event)
    window.addEventListener(SyncPushedEvent.type, heard)
    try {
      const mine = await personal()
      await add(mine)
      await syncSpaceDataFor(mine)
      expect(pushed).to.deep.equal([])
      setlists = new FakeServer()
      const team = await church()
      const { setlist } = await add(team)
      await syncSpaceDataFor(team)
      expect(pushed.map(({ teamId, written }) => [teamId, written])).to.deep.equal([
        ['team-1', { setlists: [{ setlist: setlist.id, rev: 1 }], other: false }],
      ])
    } finally {
      window.removeEventListener(SyncPushedEvent.type, heard)
    }
  })

  it('keeps a Personal space’s leader, who is a name to the server, one of its people', async () => {
    const id = await personal()
    const theirs = { ...initialSetlist('theirs'), leaderName: 'Bea' }
    setlists.setlists.set('theirs', theirs)
    await syncSpaceDataFor(id, { all: true })
    const [bea] = await inSpace(id, db => db.getAllPeople())
    expect(must(bea).name).to.equal('Bea')
    expect(must((await setlistsOf(id))[0]).leaderId).to.equal(must(bea).id)
    await inSpace(id, db =>
      db.updateSetlist('theirs', stored => {
        stored.name = 'Changed'
      })
    )
    await syncSpaceDataFor(id)
    expect(setlists.setlists.get('theirs')).to.include({ name: 'Changed', leaderName: 'Bea' })

    instead = request =>
      request === 'GET /api/v2/account/setlists'
        ? json(200, { setlists: [{ ...theirs, version: 9, leaderName: ' ' }] }, 'other')
        : null
    let said = ''
    await syncSpaceDataFor(id, { all: true }).catch(error => {
      said = error.message
    })
    expect(said).to.equal('A leader needs a name')
  })

  describe('with a setlist that was refused before', () => {
    /** The ids of the setlists in each batch sent */
    let sent: string[][]
    /** A space whose setlist `old` was refused by an earlier sync, whose toast is gone, and where the server still refuses it */
    async function refusedBefore(): Promise<{
      id: string
      add: (setlist: string) => Promise<void>
    }> {
      const id = await personal()
      const addSetlist = (setlist: string) =>
        inSpace(id, async db => void (await db.addSetlist(makeSetlist({ id: setlist, songs: [] }))))
      const write = setlists.write.bind(setlists)
      setlists.write = ops => {
        sent.push(ops.map(op => op.id))
        return ops.map(op =>
          refuses.has(op.id) ? { status: 'invalid', error: `No ${op.id}` } : must(write([op])[0])
        )
      }
      await addSetlist('old')
      await syncSpaceDataFor(id)
      clearToasts()
      sent = []
      return { id, add: addSetlist }
    }
    let refuses: Set<string>
    beforeEach(() => {
      sent = []
      refuses = new Set(['old', 'new', 'newer'])
    })
    // (what is still refused would be known as unsent in the next test)
    afterEach(async () => {
      stop?.()
      await backgroundSyncsDone()
      instead = () => null
      refuses = new Set()
      for (const id of spaces) {
        const unsent = await inSpace(id, db => db.getUnsentSetlists())
        await syncSpaceDataFor(id, { retryRefused: [...unsent.values()].map(entry => entry.id) })
      }
      expect(hasUnsentChanges()).to.equal(false)
    })

    it('sends again only what the message is about', async () => {
      const { id, add } = await refusedBefore()
      await add('new')
      await add('newer')
      await syncSpaceDataFor(id)
      expect(sent).to.deep.equal([['new', 'newer']])
      refuses = new Set()
      must(shownToast()?.action).run()
      await waitUntil(() => setlists.setlists.has('newer'), 'the setlists to be sent again')
      expect(sent).to.deep.equal([
        ['new', 'newer'],
        ['new', 'newer'],
      ])
      const unsent = await inSpace(id, db => db.getUnsentSetlists())
      expect([...unsent.keys()]).to.deep.equal(['old'])
    })

    it('does not send it again when a sync that failed is tried again', async () => {
      const { id, add } = await refusedBefore()
      instead = request =>
        request === 'POST /api/v2/account/setlists/batch' ? json(500, { error: 'broken' }) : null
      refuses = new Set()
      start()
      await add('new')
      await waitUntil(() => shownToast()?.action, 'the failure to be told of')
      expect(sent).to.deep.equal([])
      instead = () => null
      must(shownToast()?.action).run()
      await waitUntil(() => setlists.setlists.has('new'), 'the setlist to be sent')
      expect(sent.flat()).not.to.include('old')
      const unsent = await inSpace(id, db => db.getUnsentSetlists())
      expect([...unsent.keys()]).to.deep.equal(['old'])
    })
  })

  it('asks nothing of the server for a space that is on this device alone, signed out, or offline', async () => {
    const alone = await space({})
    localStorage.setItem('stay-local', '1')
    const id = await personal()
    const online = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
    try {
      await syncSpaceDataFor(id)
    } finally {
      delete (navigator as unknown as Record<string, unknown>).onLine
      expect(Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')).to.deep.equal(online)
    }
    await syncSpaceDataFor('no-such-space')
    await deleteBlob()
    await syncSpaceDataFor(id)
    await syncSpaceDataFor(alone)
    localStorage.removeItem('stay-local')
    expect(asked).to.deep.equal([])
    expect(lastSyncOf(id)).to.equal(null)
  })

  it('refuses where the app is too old for the server', async () => {
    const id = await personal()
    apiCompatibility.setRetired(true)
    let said: unknown
    await syncSpaceDataFor(id).catch(error => {
      said = error
    })
    expect((said as Error).name).to.equal('UserError')
    expect(asked).to.deep.equal([])
  })

  describe('with a song changed in two places', () => {
    it('still sends and takes the setlists, and says so after', async () => {
      const id = await personal()
      const { song } = await add(id)
      await syncSpaceDataFor(id)
      await clash(id, song.uuid)
      const { setlist } = await inSpace(id, async db => {
        const setlist = makeSetlist({ id: 'after', songs: [] })
        await db.addSetlist(setlist)
        return { setlist }
      })
      setlists.setlists.set('theirs', initialSetlist('theirs'))
      let said: unknown
      await syncSpaceDataFor(id, { all: true }).catch(error => {
        said = error
      })
      expect(said).to.be.instanceOf(LibrarySongSyncConflict)
      expect(setlists.setlists.has(setlist.id), 'this device’s was sent').to.equal(true)
      expect((await setlistsOf(id)).some(each => each.id === 'theirs')).to.equal(true)
    })

    it('holds up nothing else: what the person keeps is synced, and what was sent is known to be, at every sync until it is chosen', async () => {
      const id = await personal()
      const { song } = await add(id)
      await syncSpaceDataFor(id)
      await clash(id, song.uuid)
      start()
      await waitUntil(() => shownToast(), 'the clash to be told of')
      await inSpace(id, db => db.addSetlist(makeSetlist({ id: 'after', songs: [] })))
      await waitUntil(() => setlists.setlists.has('after'), 'the edit to be sent')
      await waitUntil(() => !hasUnsentChanges(), 'the edit to be known as sent')

      forgetSync(id)
      asked = []
      let said: unknown
      await syncSpaceDataFor(id).catch(error => {
        said = error
      })
      expect(said).to.be.instanceOf(LibrarySongSyncConflict)
      expect(asked).to.include('GET /api/v2/account/overlays')
      expect(lastSyncOf(id)).to.be.a('string')
    })

    it('tells the person of it once, with the way to choose, and not as a failure', async () => {
      const id = await personal()
      const { song } = await add(id)
      await syncSpaceDataFor(id)
      await clash(id, song.uuid)
      const visited: string[] = []
      setRouter({
        navigate: async (url: string) => {
          visited.push(url)
          return true
        },
      } as never)
      start()
      await waitUntil(() => shownToast(), 'the clash to be told of')
      const toast = must(shownToast())
      expect(toast.message).to.contain('Song')
      expect(toast.kind).to.not.equal('error')
      must(toast.action).run()
      expect(visited).to.deep.equal([`/songs/${song.uuid}?clash`])
      clearToasts()

      // (the next sync finds it again, and says nothing)
      asked = []
      window.dispatchEvent(new Event('online'))
      await waitUntil(() => asked.includes('GET /api/v2/account/setlists'), 'the next sync')
      await new Promise(resolve => setTimeout(resolve, 100))
      expect(shownToast()?.message).to.equal(undefined)
    })
  })

  describe('that the app starts by itself', () => {
    it('can be waited for, by a test', async () => {
      const id = await personal()
      let answer = () => {}
      const held = new Promise<void>(resolve => {
        answer = resolve
      })
      const serve = window.fetch
      window.fetch = async (input, init) => {
        const response = await serve(input, init)
        await held
        return response
      }
      start()
      await waitUntil(() => asked.length > 0, 'the sync as the app opens')
      expect(lastSyncOf(id), 'it is not over').to.equal(null)
      setTimeout(answer, 20)
      await backgroundSyncsDone()
      expect(lastSyncOf(id)).to.be.a('string')
    })

    it('sends an edit as it is made, and knows of it until it is sent', async () => {
      const id = await church()
      start()
      await waitUntil(() => lastSyncOf(id), 'the sync as the app opens')
      let letGo = () => {}
      const held = new Promise<void>(resolve => {
        letGo = resolve
      })
      const serve = window.fetch
      window.fetch = async (input, init) => {
        if (String(input).includes('/batch')) await held
        return serve(input, init)
      }
      const { setlist } = await add(id)
      await waitUntil(hasUnsentChanges, 'the edit to be known of')
      letGo()
      await waitUntil(() => setlists.setlists.has(setlist.id), 'the edit to be sent')
      await waitUntil(() => !hasUnsentChanges(), 'the edit to be known as sent')
    })

    it('keeps an edit that did not reach the server, says nothing of it at first, and sends it when it can', async () => {
      const id = await personal()
      start()
      await waitUntil(() => lastSyncOf(id), 'the sync as the app opens')
      instead = () => new TypeError('Failed to fetch')
      asked = []
      const { setlist } = await add(id)
      await waitUntil(() => asked.length > 0 && hasUnsentChanges(), 'the edit to be tried')
      await new Promise(resolve => setTimeout(resolve, 100))
      expect(shownToast()?.message).to.equal(undefined)
      expect(setlists.setlists.size).to.equal(0)
      // (the page goes to the background: what is not sent is left to the browser, which has nothing to do it with here)
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      })
      try {
        document.dispatchEvent(new Event('visibilitychange'))
      } finally {
        delete (document as unknown as Record<string, unknown>).visibilityState
      }
      instead = () => null
      window.dispatchEvent(new Event('online'))
      await waitUntil(() => setlists.setlists.has(setlist.id), 'the edit to be sent')
      await waitUntil(() => !hasUnsentChanges(), 'the edit to be known as sent')
    })

    it('says why it failed, once, and tries again when it is asked to', async () => {
      const id = await personal()
      await syncSpaceDataFor(id)
      instead = request =>
        request.startsWith('GET /api/v2/account/setlists')
          ? json(500, { error: 'The server is on fire' })
          : null
      start()
      await waitUntil(() => shownToast(), 'the failure to be told of')
      const toast = must(shownToast())
      expect(toast.kind).to.equal('error')
      expect(toast.details).to.contain('on fire')
      instead = () => null
      asked = []
      await must(toast.action).run()
      expect(asked).to.include('GET /api/v2/account/setlists')
    })

    it('says once that there is a setlist it cannot read, and syncs the others and what the person keeps', async () => {
      const id = await personal()
      const newer = { ...initialSetlist('newer'), songs: { of: 'a newer kind' } }
      setlists.setlists.set('newer', newer as never)
      const record = initialSetlist('readable')
      setlists.write([{ kind: 'setlist', op: 'put', id: 'readable', baseVersion: null, record }])
      start()
      await waitUntil(() => shownToast(), 'it to be told of')
      expect(must(shownToast()).details).to.contain('newer version of Chordless')
      expect((await setlistsOf(id)).map(setlist => setlist.id)).to.deep.equal(['readable'])
      expect(asked).to.include('GET /api/v2/account/overlays')
      expect(lastSyncOf(id)).to.not.equal(null)
      clearToasts()

      asked = []
      window.dispatchEvent(new Event('online'))
      await waitUntil(() => asked.includes('GET /api/v2/account/overlays'), 'the next sync')
      await backgroundSyncsDone()
      expect(shownToast()?.message).to.equal(undefined)
    })

    it('says nothing of a sync that failed as the app became too old for the server, which is told apart', async () => {
      await personal()
      instead = request => {
        if (!request.startsWith('GET /api/v2/account/setlists')) return null
        apiCompatibility.setRetired(true)
        return json(500, { error: 'Too old' })
      }
      start()
      await waitUntil(() => apiCompatibility.retired, 'the sync to fail')
      await new Promise(resolve => setTimeout(resolve, 100))
      expect(shownToast()?.message).to.equal(undefined)
    })

    it('says nothing, and asks nothing, once the app is too old for the server', async () => {
      const id = await personal()
      apiCompatibility.setRetired(true)
      start()
      await add(id)
      await new Promise(resolve => setTimeout(resolve, 100))
      expect(asked).to.deep.equal([])
      expect(shownToast()?.message).to.equal(undefined)
    })
  })

  it('says why the server refused an edit, keeps it, and sends it again when it is asked to', async () => {
    const id = await personal()
    await syncSpaceDataFor(id)
    const { setlist } = await add(id)
    instead = request =>
      request.endsWith('/batch')
        ? json(200, { results: [{ status: 'invalid', error: 'A date is needed' }] })
        : null
    await syncSpaceDataFor(id)
    const toast = must(shownToast())
    expect(toast.kind).to.equal('error')
    expect(toast.details).to.contain('A date is needed')
    expect((await setlistsOf(id)).map(each => each.id)).to.deep.equal([setlist.id])
    instead = () => null
    await must(toast.action).run()
    expect([...setlists.setlists.keys()]).to.deep.equal([setlist.id])
  })

  it('says so where a setlist was changed in two places', async () => {
    const id = await personal()
    const { setlist } = await add(id)
    await syncSpaceDataFor(id)
    const there = must(setlists.setlists.get(setlist.id))
    setlists.setlists.set(setlist.id, { ...there, name: 'Theirs', version: 2 })
    await inSpace(id, db =>
      db.updateSetlist(setlist.id, stored => {
        stored.name = 'Mine'
      })
    )
    await syncSpaceDataFor(id)
    expect(shownToast()?.message).to.be.a('string')
    expect(must(setlists.setlists.get(setlist.id)).name).to.equal('Mine')
  })

  it('is not failed by what the person keeps for themselves, which is told of apart', async () => {
    const id = await personal()
    await add(id)
    instead = request => (request.includes('overlays') ? json(500, { error: 'no' }) : null)
    await syncSpaceDataFor(id)
    expect(lastSyncOf(id)).to.be.a('string')
    expect(setlists.setlists.size).to.equal(1)
  })

  it('says that a library is another account’s, where the person has been asked what to do and left it', async () => {
    const id = await personal()
    await handleLostLibrary(must(await getSpaceById(id)), {
      ask: async () => 'later',
      startEmpty: async () => {},
    })
    instead = request =>
      request.includes('/api/v2/libraries/') ? json(404, { error: 'No such library' }) : null
    let said: unknown
    await syncSpaceDataFor(id).catch(error => {
      said = error
    })
    expect((said as Error).name).to.equal('UserError')
    // (any other failure is itself)
    instead = request =>
      request.includes('/api/v2/libraries/') ? json(404, { error: 'Gone' }) : null
    await syncSpaceDataFor(id).catch(error => {
      said = error
    })
    expect((said as Error).message).to.equal('Gone')
  })

  it('starts again, empty, where the library is another account’s and the person chooses that', async () => {
    const id = await personal()
    await add(id)
    instead = request =>
      request.includes('/api/v2/libraries/') ? json(404, { error: 'No such library' }) : null
    const syncing = syncSpaceDataFor(id)
    const dialog = () => document.querySelector('lost-library-dialog')
    await waitUntil(dialog, 'the person to be asked')
    instead = () => null
    must(dialog()).dispatchEvent(new LostLibraryChoiceEvent('empty'))
    await syncing
    expect(Boolean(dialog())).to.equal(false)
    expect(await setlistsOf(id)).to.deep.equal([])
    expect([...library.songs.keys()], 'nothing of the other’s is sent').to.deep.equal([])
  })

  it('takes the page going to the background, and an edit made there', async () => {
    const id = await personal()
    start()
    await waitUntil(() => lastSyncOf(id), 'the sync as the app opens')
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    try {
      const { setlist } = await add(id)
      await waitUntil(() => setlists.setlists.has(setlist.id), 'the edit to be sent')
    } finally {
      delete (document as unknown as Record<string, unknown>).hidden
    }
  })

  describe('that is moved to the server', () => {
    it('has all it holds sent, and syncs there from then on', async () => {
      const id = await space({})
      const { song, setlist } = await add(id)
      const told: [number, number][] = []
      await moveSpaceToServerNow(id, false, (sent, total) => told.push([sent, total]))
      expect(must(must(await getSpaceById(id)).server).libraryId).to.equal('lib1')
      expect([...library.songs.keys()]).to.deep.equal([song.uuid])
      expect([...setlists.setlists.keys()]).to.deep.equal([setlist.id])
      expect(told.at(-1)).to.deep.equal([1, 1])
    })

    it('is left as it was where the account has something there, or it is not one that moves', async () => {
      const id = await space({})
      setlists.setlists.set('theirs', initialSetlist('theirs'))
      let said: unknown
      await moveSpaceToServerNow(id).catch(error => {
        said = error
      })
      expect(said).to.be.instanceOf(ServerHasDataError)
      expect(must(await getSpaceById(id)).server).to.equal(undefined)
      await moveSpaceToServerNow(await church()).catch(error => {
        said = error
      })
      expect((said as Error).message).to.contain('Only a Personal space')
    })
  })
})
