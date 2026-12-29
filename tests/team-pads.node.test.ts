/**
 * The rules of a pad set's routes (worker/src/team-pads.ts), which a library's pads use (library-pads.ts): who may read,
 * add and replace, that an upload below an admin only adds, and the limits on what is taken. The pads are in memory, and the
 * set's tree is a plain list of what was made.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { Hono } from 'hono'
import type { TeamRole } from '../src/js/spaces/team-roles.ts'
import { refusing } from '../worker/src/http.ts'
import { MAX_PAD_BYTES, padRoutes } from '../worker/src/team-pads.ts'
import { MemoryStorage } from './memory-storage.ts'

const mp3 = (bytes: number[] = [1, 2, 3]) =>
  new Blob([new Uint8Array(bytes)], { type: 'audio/mpeg' })

function made() {
  const storage = new MemoryStorage()
  const known = new Set<string>()
  let nothing = false
  const call = async (role: TeamRole, path: string, init?: RequestInit) => {
    nothing = false
    const api = new Hono()
    for (const route of padRoutes) {
      api.on(route.method, route.path.replace(/\{(\w+)\}/g, ':$1'), c =>
        refusing(() =>
          route.handler(
            {
              pads: storage.pads,
              role,
              owned: async ref => known.has(ref),
            },
            c.req.raw,
            c.req.param()
          )
        )
      )
    }
    api.notFound(() => {
      nothing = true
      return new Response(null)
    })
    const answer = await api.request(path, init)
    // (what the space is shown is what it owns from then on)
    for (const set of await storage.pads.listSets()) {
      known.add(set.ref)
      for (const file of await storage.pads.listFiles(set.ref)) known.add(file.ref)
    }
    return answer
  }
  /** Whether the routes left the request to something else (they answered none) */
  const left = async (role: TeamRole, path: string, init?: RequestInit) => {
    await call(role, path, init)
    return nothing
  }
  const json = (body: unknown): RequestInit => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const put = (audio: Blob): RequestInit => ({
    method: 'PUT',
    headers: { 'Content-Type': audio.type },
    body: audio,
  })
  const makeSet = async (role: TeamRole, name: string) => {
    const response = await call(role, '/pads', json({ name }))
    assert.equal(response.status, 200)
    return ((await response.json()) as { ref: string }).ref
  }
  return { call, left, json, put, makeSet }
}

describe('pad set routes', () => {
  test('below an admin, a set or a key that is there is not replaced; an admin replaces a set', async () => {
    const { call, json, put, makeSet } = made()
    const set = await makeSet('admin', 'Warm pads')
    await call('admin', `/pads/${set}/files/C`, put(mp3()))
    for (const role of ['reader', 'writer'] as const) {
      const again = await call(role, '/pads', json({ name: 'Warm pads' }))
      assert.equal(again.status, 409)
      assert.match(((await again.json()) as { error: string }).error, /another name/)
      assert.equal((await call(role, `/pads/${set}/files/C`, put(mp3()))).status, 409)
      assert.equal((await call(role, `/pads/${set}/trash`, { method: 'POST' })).status, 403)
    }
    assert.equal((await call('reader', `/pads/${set}/files/D`, put(mp3()))).status, 204)
    assert.equal(await makeSet('admin', 'Warm pads'), set)
    assert.equal((await call('admin', `/pads/${set}/trash`, { method: 'POST' })).status, 204)
    assert.deepEqual(await (await call('admin', `/pads/${set}/files`)).json(), [])
  })

  test('takes a key by its other names, and refuses what is not a pad', async () => {
    const { call, left, put, makeSet } = made()
    const set = await makeSet('reader', 'Warm pads')
    assert.equal((await call('reader', `/pads/${set}/files/Bb`, put(mp3()))).status, 204)
    assert.equal((await call('reader', `/pads/${set}/files/H`, put(mp3()))).status, 400)
    const text = new Blob(['not audio'], { type: 'text/plain' })
    assert.equal((await call('reader', `/pads/${set}/files/D`, put(text))).status, 415)
    assert.equal((await call('reader', `/pads/${set}/files/D`, put(mp3([])))).status, 400)
    const big = new Blob([new Uint8Array(MAX_PAD_BYTES + 1)], { type: 'audio/mpeg' })
    assert.equal((await call('reader', `/pads/${set}/files/D`, put(big))).status, 413)
    const said = await call('reader', `/pads/${set}/files/C`, {
      method: 'PUT',
      headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': String(MAX_PAD_BYTES + 1) },
      body: new Uint8Array([1]),
    })
    assert.equal(said.status, 413)
    assert.equal(await left('reader', `/pads/${set}/files`, { method: 'POST' }), true)
  })

  test('stops an upload at the first chunk over the limit even with an understated length', async () => {
    const { call, makeSet } = made()
    const set = await makeSet('reader', 'Warm pads')
    const chunk = new Uint8Array(MAX_PAD_BYTES / 2)
    let cancelled = false
    let sent = 0
    const body = new ReadableStream(
      {
        pull(controller) {
          if (sent++ < 2) controller.enqueue(chunk)
          else if (sent === 3) controller.enqueue(new Uint8Array([1]))
          else controller.close()
        },
        cancel() {
          cancelled = true
        },
      },
      { highWaterMark: 0 }
    )
    const response = await call('reader', `/pads/${set}/files/C`, {
      method: 'PUT',
      headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': '1' },
      body,
      duplex: 'half',
    } as RequestInit)
    assert.equal(response.status, 413)
    assert.ok(cancelled)
    assert.equal(sent, 3)
    assert.deepEqual(await (await call('reader', `/pads/${set}/files`)).json(), [])
  })

  test('reaches nothing the space does not own, and has no other paths', async () => {
    const { call, left, put } = made()
    for (const path of ['/pads/NOPE/files', '/pads/NOPE/files/C', '/pads/NOPE/trash']) {
      const method = path.endsWith('trash') ? 'POST' : path.endsWith('/C') ? 'PUT' : 'GET'
      const init = method === 'PUT' ? put(mp3()) : { method }
      assert.equal((await call('admin', path, init)).status, 404, path)
    }
    assert.equal((await call('admin', '/pads/files/NOPE')).status, 404)
    assert.equal(await left('admin', '/pads/nonsense/path/here'), true)
  })

  test('a set has a name of one line, up to 100 characters', async () => {
    const { call, json } = made()
    for (const name of ['', '   ', 'a'.repeat(101), 'two\nlines', 42]) {
      assert.equal((await call('reader', '/pads', json({ name }))).status, 400)
    }
  })
})
