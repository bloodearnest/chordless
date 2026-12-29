import { expect } from '@open-wc/testing'
import { ChordlessDB } from '../src/js/db.ts'
import { addChart } from '../src/js/library/song-add.ts'
import { createSetlist } from '../src/js/setlist/new-setlist.ts'
import {
  databaseExists,
  forgetShare,
  LEGACY_SHARE_DB_PREFIX,
  listSharedWithMe,
  openShare,
  reloadShare,
  SHARED_DB_ID,
  shareSetlistId,
  tidySharedWithMe,
} from '../src/js/share/share-receiver.ts'
import { apiCompatibility } from '../src/js/sync/api-compatibility.ts'
import { must } from './must.ts'
import { deleteDatabase, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, afterEach } = window

suppressConsoleLogs()

describe('What was received, kept on this device', () => {
  const FILE = `sh_${'a'.repeat(22)}`
  const OTHER_FILE = `sh_${'b'.repeat(22)}`
  const extraDatabases: string[] = []

  /** A setlist as opening a share leaves it in the shared database (its chart is the same in each, so it is one song) */
  const receive = async (fileId: string, over: { expires?: string; setlistId?: string } = {}) => {
    const db = new ChordlessDB(SHARED_DB_ID)
    await db.init()
    const record = await addChart(db, '{title: Alpha}\n{key: G}\n[G]Alpha line', {
      variantLabel: 'Shared',
      importSource: 'share',
      makeDefault: 'newest',
      title: 'Alpha',
    })
    await db.saveSetlist({
      ...createSetlist({ date: '2026-10-11' }),
      id: shareSetlistId(fileId),
      songs: [
        { order: 0, songId: record.id, songUuid: record.uuid, key: 'A', tempo: null, notes: '' },
      ],
      received: {
        fileId,
        key: '',
        etag: '"e1"',
        expires: over.expires ?? '2099-01-01',
        ...(over.setlistId && { setlistId: over.setlistId }),
      },
    })
    db.db?.close()
  }

  /** What the shared database holds now */
  const inside = async () => {
    const db = new ChordlessDB(SHARED_DB_ID)
    await db.init()
    const contents = { setlists: await db.getAllSetlists(), songs: await db.getAllSongs(), db }
    db.db?.close()
    return contents
  }

  afterEach(async () => {
    await deleteDatabase(SHARED_DB_ID)
    for (const name of extraDatabases.splice(0)) await deleteDatabase(name)
  })

  describe('forgetting a share', () => {
    it('removes its setlist from the database it is given', async () => {
      await receive(FILE)
      const db = new ChordlessDB(SHARED_DB_ID)
      await db.init()
      await forgetShare(FILE, db)
      expect(await db.getSetlist(shareSetlistId(FILE))).to.equal(undefined)
      db.db?.close()
    })

    it('removes it from the shared database when not given one, and does nothing if there is none', async () => {
      await forgetShare(FILE)
      expect((await indexedDB.databases()).map(database => database.name)).to.not.include(
        SHARED_DB_ID
      )

      await receive(FILE)
      await forgetShare(FILE)
      expect((await inside()).setlists).to.deep.equal([])
    })
  })

  it('takes a database to exist where the browser cannot list them', async () => {
    const real = indexedDB.databases
    ;(indexedDB as { databases?: unknown }).databases = undefined
    try {
      expect(await databaseExists('anything')).to.equal(true)
    } finally {
      indexedDB.databases = real
    }
  })

  describe('tidying what was received', () => {
    it('removes the setlists of expired shares at start-up, and only those, never songs', async () => {
      await receive(FILE, { expires: '2026-10-20' })
      await receive(OTHER_FILE, { expires: '2099-01-01' })
      expect(await tidySharedWithMe({ today: '2026-10-19', spaceIds: [] })).to.deep.equal({
        expired: 0,
        joined: 0,
      })
      expect((await inside()).setlists).to.have.length(2)
      expect(await tidySharedWithMe({ today: '2026-10-21', spaceIds: [] })).to.deep.equal({
        expired: 1,
        joined: 0,
      })
      const { setlists, songs } = await inside()
      expect(setlists.map(setlist => setlist.id)).to.deep.equal([shareSetlistId(OTHER_FILE)])
      expect(songs).to.have.length(1)
    })

    it('removes a setlist the user now has in a space', async () => {
      const space = new ChordlessDB(`org-${crypto.randomUUID()}`)
      extraDatabases.push(space.dbName)
      await space.init()
      const mine = await space.saveSetlist(createSetlist({ date: '2026-10-11' }))
      space.db?.close()

      // One share is of that setlist (it carries its id), the other of another
      await receive(FILE, { setlistId: mine.id })
      await receive(OTHER_FILE, { setlistId: 'somebody-elses' })

      expect(
        await tidySharedWithMe({ today: '2026-10-12', spaceIds: [space.dbName] })
      ).to.deep.equal({ expired: 0, joined: 1 })
      const { setlists, songs } = await inside()
      expect(setlists.map(setlist => setlist.id)).to.deep.equal([shareSetlistId(OTHER_FILE)])
      expect(songs).to.have.length(1)
    })

    it('looks past a space that has no database here, or one that will not open', async () => {
      const ours = new ChordlessDB(`org-${crypto.randomUUID()}`)
      const broken = new ChordlessDB(`org-${crypto.randomUUID()}`)
      extraDatabases.push(ours.dbName, broken.dbName)
      await ours.init()
      const mine = await ours.saveSetlist(createSetlist({ date: '2026-10-11' }))
      ours.db?.close()
      await broken.init()
      broken.db?.close()
      await receive(FILE, { setlistId: mine.id })

      const realInit = ChordlessDB.prototype.init
      const realError = console.error
      const errors: unknown[][] = []
      console.error = (...args) => errors.push(args)
      ChordlessDB.prototype.init = async function () {
        if (this.dbName === broken.dbName) throw new Error('damaged')
        return realInit.call(this)
      }
      try {
        const tidied = await tidySharedWithMe({
          today: '2026-10-12',
          spaceIds: ['org-with-no-database', broken.dbName, ours.dbName],
        })
        expect(tidied).to.deep.equal({ expired: 0, joined: 1 })
      } finally {
        ChordlessDB.prototype.init = realInit
        console.error = realError
      }
      expect(errors).to.have.length(1)
    })

    it('gives up quietly, and keeps what was received, if it cannot tidy', async () => {
      await receive(FILE)
      const realError = console.error
      const realList = ChordlessDB.prototype.getAllSetlists
      const errors: unknown[][] = []
      console.error = (...args) => errors.push(args)
      ChordlessDB.prototype.getAllSetlists = async () => {
        throw new Error('database closed')
      }
      try {
        const tidied = await tidySharedWithMe({ today: '2026-10-12', spaceIds: [] })
        expect(tidied).to.deep.equal({ expired: 0, joined: 0 })
      } finally {
        ChordlessDB.prototype.getAllSetlists = realList
        console.error = realError
      }
      expect(errors).to.have.length(1)
      expect((await inside()).setlists).to.have.length(1)
    })

    it('deletes the per-share databases of before there was one for all', async () => {
      const legacy = new ChordlessDB(`${LEGACY_SHARE_DB_PREFIX}${FILE}`)
      await legacy.init()
      legacy.db?.close()
      await tidySharedWithMe({ spaceIds: [] })
      expect((await indexedDB.databases()).map(database => database.name)).to.not.include(
        legacy.dbName
      )
    })

    it('lists what is current, newest first, for the home page', async () => {
      await receive(FILE)
      const listed = await listSharedWithMe()
      expect(listed.map(setlist => setlist.id)).to.deep.equal([shareSetlistId(FILE)])
    })

    it('has nothing to list, and makes no database, when nothing was received', async () => {
      expect(await listSharedWithMe()).to.deep.equal([])
      expect((await indexedDB.databases()).map(database => database.name)).to.not.include(
        SHARED_DB_ID
      )
    })
  })
})

describe('Receiving a link to a share the Worker keeps', () => {
  const ID = 'sh_aaaaaaaaaaaaaaaaaaaaaa'
  const OTHER = 'sh_bbbbbbbbbbbbbbbbbbbbbb'

  const body = (over: { expiresAt?: string; chart?: string | null; songs?: number } = {}) => ({
    shareId: ID,
    expiresAt: over.expiresAt ?? '2099-01-01T23:59:59.999Z',
    setlist: {
      setlistId: 'set-1',
      date: '2026-10-11',
      time: '10:30',
      type: 'Church Service',
      name: '',
      leader: 'Ann Smith',
      songs: [
        {
          songUuid: 'u1',
          songId: 'title-alpha',
          title: 'Alpha',
          key: 'A',
          tempo: 90,
          notes: 'repeat 4x',
          annotations: [],
        },
        ...(over.songs === 2
          ? [
              {
                songUuid: 'u2',
                songId: 'title-draft',
                title: 'Draft',
                key: 'C',
                tempo: null,
                notes: '',
                annotations: [],
              },
            ]
          : []),
      ],
    },
    songs: [
      {
        songUuid: 'u1',
        title: 'Alpha',
        bundle:
          over.chart === null
            ? null
            : {
                format: 1,
                chordpro: over.chart ?? '{title: Alpha}\n{key: G}\n[G]Alpha line',
                musicxml: null,
              },
      },
      ...(over.songs === 2 ? [{ songUuid: 'u2', title: 'Draft', bundle: null }] : []),
    ],
  })

  /** The Worker's answer for a share, and what it was asked */
  const worker = (data = body(), etag = '"abc"') => {
    const calls: { url: string; init?: RequestInit }[] = []
    const fetchFile = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      if (new Headers(init?.headers).get('If-None-Match') === etag)
        return new Response(null, { status: 304 })
      return Response.json(data, { headers: { ETag: etag } })
    }) as unknown as typeof fetch
    return { fetchFile, calls }
  }
  const status = (code: number, type = 'application/json') =>
    (async () =>
      new Response('x', {
        status: code,
        headers: { 'Content-Type': type },
      })) as unknown as typeof fetch
  const offline = (async () => {
    throw new TypeError('Failed to fetch')
  }) as unknown as typeof fetch

  const open = async (fetchFile: typeof fetch, id = ID, fresh = false) => {
    const result = await openShare(id, { fetchFile, fresh })
    if (result.state === 'ready') result.db.db?.close()
    return result
  }
  it('keeps the annotations that are well formed, and leaves the rest out', async () => {
    const data = body()
    const good = {
      id: 'a',
      anchor: { kind: 'song' },
      body: { kind: 'text', text: 'Slowly' },
      modified: '2026-12-27',
    }
    const [song] = data.setlist.songs as { annotations: unknown[] }[]
    if (song) song.annotations = [good, { id: 'no-body' }, 'junk']
    const opened = await open(worker(data).fetchFile)
    expect(opened.state === 'ready' && opened.setlist.songs[0]?.annotations).to.deep.equal([good])
  })

  const inside = async () => {
    const db = new ChordlessDB(SHARED_DB_ID)
    await db.init()
    const contents = { setlists: await db.getAllSetlists(), songs: await db.getAllSongs() }
    db.db?.close()
    return contents
  }

  afterEach(async () => {
    await deleteDatabase(SHARED_DB_ID)
  })

  it('says a link to a Drive file has ended: Drive is gone, and nothing is fetched', async () => {
    const { fetchFile, calls } = worker()
    expect(await openShare('1gaujHBXmLfJDPtBn5plrCrTukHnkIB8Y', { fetchFile })).to.deep.equal({
      state: 'ended',
    })
    expect(calls).to.deep.equal([])
  })

  it('fetches it again as it is now when the live channel says it was updated, and keeps it', async () => {
    await open(worker().fetchFile)
    const { fetchFile, calls } = worker(body(), '"def"')
    await reloadShare(ID, { fetchFile })
    expect(calls[0].url).to.contain('/api/shares/')
    // (as it is now, not as the Worker's cache has it: no tag is sent, and the new one is kept)
    expect(new Headers(calls[0].init?.headers).get('If-None-Match')).to.equal(null)
    const { setlists } = await inside()
    expect(must(setlists[0]).received?.etag).to.equal('"def"')
  })

  it('opens it with no key, and keeps the setlist and its songs, with the end it was given', async () => {
    const { fetchFile, calls } = worker()
    const result = await openShare(ID, { fetchFile })
    if (result.state !== 'ready') throw new Error(result.state)
    expect(result.fresh).to.equal(true)
    expect(calls[0].url).to.equal(`/api/shares/${ID}`)
    const setlist = must(await result.db.getSetlist(shareSetlistId(ID)))
    expect(setlist.songs).to.have.length(1)
    expect(setlist.songs[0]).to.include({ key: 'A', notes: 'repeat 4x', order: 0 })
    expect(setlist.received).to.deep.include({
      fileId: ID,
      key: '',
      etag: '"abc"',
      expires: '2099-01-01',
      expiresAt: '2099-01-01T23:59:59.999Z',
      setlistId: 'set-1',
      leaderName: 'Ann Smith',
    })
    expect((await result.db.getAllSongs()).map(song => song.title)).to.deep.equal(['Alpha'])
    result.db.db?.close()
  })

  it('keeps the leader’s note on the setlist, and only as text', async () => {
    const shared = body()
    const noted = await open(
      worker({ ...shared, setlist: { ...shared.setlist, note: 'Practice at 9' } } as never)
        .fetchFile
    )
    expect(noted.state).to.equal('ready')
    expect((await inside()).setlists[0].note).to.equal('Practice at 9')
    const odd = { ...shared, setlist: { ...shared.setlist, note: { a: 1 } } } as never
    await openShare(ID, { fetchFile: worker(odd, '"odd"').fetchFile, fresh: true }).then(again => {
      if (again.state === 'ready') again.db.db?.close()
    })
    expect((await inside()).setlists[0].note).to.equal(undefined)
  })

  it('leaves out a song the Worker has no chart for', async () => {
    const result = await open(worker(body({ songs: 2 })).fetchFile)
    expect(result.state).to.equal('ready')
    const { setlists, songs } = await inside()
    expect(setlists[0].songs).to.have.length(1)
    expect(songs.map(song => song.title)).to.deep.equal(['Alpha'])
  })

  it('asks whether the copy it has is current, and keeps it on a 304', async () => {
    const { fetchFile, calls } = worker()
    await open(fetchFile)
    const again = await openShare(ID, { fetchFile })
    if (again.state !== 'ready') throw new Error(again.state)
    expect(again.fresh).to.equal(false)
    expect(new Headers(calls[1].init?.headers).get('If-None-Match')).to.equal('"abc"')
    again.db.db?.close()
    // (told it changed, it asks for the file as it is now, whatever it holds)
    const fresh = await openShare(ID, {
      fetchFile: worker(body(), '"new"').fetchFile,
      fresh: true,
    })
    if (fresh.state !== 'ready') throw new Error(fresh.state)
    expect(fresh.fresh).to.equal(true)
    expect(must(await fresh.db.getSetlist(shareSetlistId(ID))).received?.etag).to.equal('"new"')
    fresh.db.db?.close()
  })

  it('takes the setlist, and its songs, off the device when the Worker says it ended or never was', async () => {
    await open(worker().fetchFile)
    expect(await open(status(410))).to.deep.equal({ state: 'ended' })
    let held = await inside()
    expect(held.setlists).to.have.length(0)
    expect(held.songs).to.have.length(0)
    expect(await open(status(404), OTHER)).to.deep.equal({ state: 'ended' })
    held = await inside()
    expect(held.setlists).to.have.length(0)
  })

  it('keeps an ordinary 403 separate from an update refusal', async () => {
    await open(worker().fetchFile)
    const forbidden = async () =>
      Response.json({ error: 'Cross-origin requests are not allowed' }, { status: 403 })
    expect((await open(forbidden)).state).to.equal('ready')
    expect(apiCompatibility.retired).to.equal(false)
  })

  it('keeps an unexpired share on API retirement and still honours a genuine 410 after rollback', async () => {
    await open(worker().fetchFile)
    const before = await inside()
    const retired = async () => Response.json({ error: 'CLIENT_UPDATE_REQUIRED' }, { status: 403 })
    try {
      const result = await open(retired)
      expect(result.state).to.equal('ready')
      expect(apiCompatibility.retired).to.equal(true)
      expect(await inside()).to.deep.equal(before)
      const blocked = worker()
      expect((await open(blocked.fetchFile)).state).to.equal('ready')
      expect(await open(blocked.fetchFile, OTHER)).to.deep.equal({
        state: 'unavailable',
        offline: false,
      })
      expect(blocked.calls).to.be.empty
    } finally {
      apiCompatibility.setRetired(false)
    }
    expect(await open(status(410))).to.deep.equal({ state: 'ended' })
    expect((await inside()).setlists).to.be.empty
  })

  it('keeps the songs another received setlist still uses when one ends', async () => {
    await open(worker().fetchFile)
    await open(worker({ ...body(), shareId: OTHER }).fetchFile, OTHER)
    expect((await inside()).setlists).to.have.length(2)
    await open(status(410))
    const held = await inside()
    expect(held.setlists).to.have.length(1)
    expect(held.songs.map(song => song.title)).to.deep.equal(['Alpha'])
  })

  it('keeps the chart of a deleted library song and marks the received setlist entry', async () => {
    const contents = body()
    const { fetchFile } = worker({
      ...contents,
      songs: contents.songs.map(song => ({ ...song, deletedChart: true })),
    })
    expect((await open(fetchFile)).state).to.equal('ready')
    const held = await inside()
    expect(held.setlists[0].songs[0].deletedChart).to.equal(true)
    expect(held.songs.map(song => song.title)).to.deep.equal(['Alpha'])
  })

  it('rechecks an expired local deadline and accepts the Worker’s extension', async () => {
    await open(worker(body({ expiresAt: new Date(Date.now() + 1000).toISOString() })).fetchFile)
    const passed = worker()
    const db = new ChordlessDB(SHARED_DB_ID)
    await db.init()
    const kept = must(await db.getSetlist(shareSetlistId(ID)))
    await db.saveSetlist({
      ...kept,
      received: {
        ...(kept.received as NonNullable<typeof kept.received>),
        expiresAt: '2020-01-01T00:00:00.000Z',
      },
    })
    db.db?.close()
    expect(await tidySharedWithMe({ spaceIds: [], fetchFile: passed.fetchFile })).to.deep.equal({
      expired: 0,
      joined: 0,
    })
    expect(passed.calls).to.have.length(1)
    const updated = must((await inside()).setlists[0])
    expect(updated.received?.expiresAt).to.equal('2099-01-01T23:59:59.999Z')

    const reopened = new ChordlessDB(SHARED_DB_ID)
    await reopened.init()
    await reopened.saveSetlist({
      ...updated,
      received: { ...must(updated.received), expiresAt: '2020-01-01T00:00:00.000Z' },
    })
    reopened.db?.close()
    expect(await tidySharedWithMe({ spaceIds: [], fetchFile: offline })).to.deep.equal({
      expired: 1,
      joined: 0,
    })
    expect((await inside()).setlists).to.be.empty
  })

  it('shows the copy it has when the Worker cannot be reached or fails, and says so when it has none', async () => {
    expect(await open(offline)).to.deep.equal({ state: 'unavailable', offline: true })
    expect(await open(status(500))).to.deep.equal({ state: 'unavailable', offline: false })
    expect(await open(status(200, 'text/html'))).to.deep.equal({
      state: 'unavailable',
      offline: false,
    })
    await open(worker().fetchFile)
    for (const answer of [offline, status(500), status(200, 'text/html')]) {
      const result = await openShare(ID, { fetchFile: answer })
      expect(result.state).to.equal('ready')
      if (result.state === 'ready') {
        expect(result.fresh).to.equal(false)
        result.db.db?.close()
      }
    }
  })
})
