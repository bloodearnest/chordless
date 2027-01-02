import type { SpaceSetlist } from '../src/js/sync/space-data-types.ts'
import { expect, seedSong, test } from './fixtures.ts'

test('D1 metadata sends after the local commit without a debounce and replays offline edits on reconnect', async ({
  page,
  context,
}) => {
  // (a church's team, made from a space on the page: not a thing on a device on libraries, whose teams come from what the server lists)
  await page.addInitScript(() => localStorage.setItem('libraries', '0'))
  await seedSong(page, { setlistId: 'd1-service' })
  const initial: SpaceSetlist = {
    setlistId: 'd1-service',
    date: '2026-10-11',
    time: '10:30',
    type: 'Church Service',
    name: 'Initial',
    leaderId: null,
    createdBy: null,
    createdAt: '2026-10-11T10:00:00Z',
    body: {},
    songs: [],
    version: 1,
    modifiedAt: '2026-10-11T10:00:00Z',
  }
  await page.evaluate(async initial => {
    const { storeSignIn } = await import('/js/account/google-auth.ts')
    const { updateSpace } = await import('/js/spaces/space.ts')
    const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
    const { syncSpaceDataFor } = await import('/js/sync/space-data-runtime.ts')
    const server = { row: initial, writes: 0 }
    window.d1SpaceServer = server
    // The page is controlled by a service worker, so mock at the page's HTTP boundary, before it.
    const realFetch = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href)
      // (the made-up session below is one the Worker would not know: the app's check of it at start says it is good)
      if (url.pathname === '/session/cookie') return Response.json({ signed_in: true })
      // (the church has the team, and nothing in its library: the song on the page is this person's to read there, not to add)
      if (url.pathname === '/api/v2/churches')
        return Response.json([{ id: 'wire-church', name: 'Wire', role: 'writer', licences: {} }])
      if (url.pathname === '/api/v2/churches/wire-church/teams')
        return Response.json([{ id: 'wire-team', name: 'Wire', archivedAt: null, followed: 1 }])
      if (!url.pathname.startsWith('/api/v2/teams/wire-team/')) return realFetch(input, init)
      if (url.pathname.startsWith('/api/v2/teams/wire-team/library/'))
        return init?.method === 'PUT'
          ? Response.json({ error: 'Read only' }, { status: 403 })
          : Response.json({ songs: [], creators: [] })
      if (url.pathname.endsWith('/batch')) {
        const { ops } = JSON.parse(String(init?.body))
        const results = ops.map(op => {
          if (op.kind !== 'setlist') throw new Error(`Unexpected ${op.kind} write`)
          if (op.baseVersion !== server.row.version)
            return { status: 'conflict', current: server.row }
          server.row = { ...op.record, version: server.row.version + 1 }
          server.writes++
          return { status: 'ok', version: server.row.version }
        })
        return Response.json({ results })
      }
      const etag = `"${server.row.version}"`
      if (new Headers(init?.headers).get('If-None-Match') === etag)
        return new Response(null, { status: 304, headers: { ETag: etag } })
      return Response.json(
        { songs: [], setlists: [server.row], people: [], padSets: [], from: null },
        { headers: { ETag: etag } }
      )
    }
    await storeSignIn('', {
      session: {
        access_token: 'account-token',
        refresh_token: 'refresh',
        expires_at: '2030-01-01T00:00:00Z',
      },
    })
    const db = await openDefaultSpace()
    const id = db.spaceId
    db.db?.close()
    await updateSpace(id, {
      team: { id: 'wire-team', role: 'writer', churchId: 'wire-church', followed: true },
    })
    await syncSpaceDataFor(id)
  }, initial)
  const serverName = () => page.evaluate(() => window.d1SpaceServer?.row.name)
  const writes = () => page.evaluate(() => window.d1SpaceServer?.writes)
  // With page timers paused, neither Drive's debounce nor a periodic tick can deliver these writes.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 60_000))
  await page.evaluate(async () => {
    const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
    await (await openDefaultSpace()).updateSetlist('d1-service', row => {
      row.name = 'Online edit'
    })
  })
  await expect.poll(serverName).toBe('Online edit')
  await expect.poll(writes).toBe(1)
  await context.setOffline(true)
  await page.evaluate(async () => {
    const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
    await (await openDefaultSpace()).updateSetlist('d1-service', row => {
      row.name = 'Offline edit'
    })
  })
  expect(await serverName()).toBe('Online edit')
  await context.setOffline(false)
  await expect.poll(serverName).toBe('Offline edit')
  expect(await writes()).toBe(2)
})
