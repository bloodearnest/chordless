import { expect } from '@open-wc/testing'
import { TeamError } from '../src/js/account/worker-call.ts'
import { PAD_FILE_KEYS } from '../src/js/media/pad-keys.ts'
import { LibraryPads } from '../src/js/storage/library-pads.ts'
import { serverPadsFor } from '../src/js/storage/space-storage.ts'

const { describe, it } = window

interface Seen {
  method: string
  path: string
  type: string | null
  auth: string | null
  body: string
}

function pads(
  answer: (seen: Seen) => Response | Promise<Response>,
  of: { library: string } | { team: string } = { library: 'lib 1' }
) {
  const seen: Seen[] = []
  const storage = new LibraryPads(
    {
      origin: 'https://chordless.test',
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers)
        const one: Seen = {
          method: init?.method ?? 'GET',
          path: new URL(String(input)).pathname,
          type: headers.get('Content-Type'),
          auth: headers.get('Authorization'),
          body: init?.body instanceof Blob ? `blob:${init.body.size}` : String(init?.body ?? ''),
        }
        seen.push(one)
        return answer(one)
      }) as typeof fetch,
    },
    of
  )
  return { storage, seen }
}

describe('a moved space’s pads, through the Worker', () => {
  it('lists the sets, and makes one by name, in the library’s own path', async () => {
    const { storage, seen } = pads(one =>
      one.method === 'POST'
        ? Response.json({ ref: 'SET1' })
        : Response.json([{ ref: 'SET1', name: 'Warm', modified: '2026-11-25T10:00:00.000Z' }])
    )
    expect(await storage.listSets()).to.deep.equal([
      { ref: 'SET1', name: 'Warm', modified: '2026-11-25T10:00:00.000Z' },
    ])
    expect(await storage.ensureSet('Warm')).to.equal('SET1')
    expect(seen.map(each => `${each.method} ${each.path}`)).to.deep.equal([
      'GET /api/v2/libraries/lib%201/pads',
      'POST /api/v2/libraries/lib%201/pads',
    ])
    expect(seen[1].body).to.equal('{"name":"Warm"}')
    expect(seen[0].auth).to.equal(null)
  })

  it('only publishes after staging every key, with the revision it started from', async () => {
    const modified = '2026-11-25T10:00:00.000Z'
    const { storage, seen } = pads(one => {
      if (one.path.endsWith('/stage')) return Response.json({ hash: 'stage-hash' })
      if (one.path.endsWith('/publish')) return Response.json({ ref: 'SET1' })
      return Response.json([{ ref: 'SET1', name: 'Warm', modified }])
    })
    // (a pad is read only when those before it have been sent, so that a device holds one at a time)
    const staged = () => seen.filter(call => call.path.endsWith('/stage')).length
    const sentBefore: number[] = []
    const read = async () => {
      sentBefore.push(staged())
      return new Uint8Array([42])
    }
    const progress: number[] = []
    expect(await storage.replaceSet('Warm', read, done => progress.push(done))).to.equal('SET1')
    expect(progress).to.deep.equal(Array.from({ length: PAD_FILE_KEYS.length + 1 }, (_, n) => n))
    expect(sentBefore).to.deep.equal(PAD_FILE_KEYS.map((_, n) => n))
    expect(JSON.parse(seen.at(-1)?.body ?? '')).to.deep.equal({
      name: 'Warm',
      expected: modified,
      files: PAD_FILE_KEYS.map(() => 'stage-hash'),
    })
    const unreadable = async (key: string) => {
      if (key === 'D') throw new Error('Cannot read D')
      return new Uint8Array([42])
    }
    await storage.replaceSet('Warm', unreadable).then(
      () => expect.fail('a pad that cannot be read should prevent publication'),
      error => expect(error.message).to.equal('Cannot read D')
    )
    expect(seen.filter(call => call.path.endsWith('/publish'))).to.have.length(1)
    await storage.replaceSet('New', read)
    expect(JSON.parse(seen.at(-1)?.body ?? '').expected).to.equal(null)
  })

  it('lists a set’s files, and none for a set that is not there', async () => {
    const { storage } = pads(one =>
      one.path.includes('/GONE/')
        ? Response.json({ error: 'No such pad set' }, { status: 404 })
        : one.path.includes('/BAD/')
          ? Response.json({ error: 'Broken' }, { status: 500 })
          : Response.json([{ ref: 'S:C', name: 'C.mp3', padKey: 'C', type: 'audio/mpeg', size: 5 }])
    )
    expect((await storage.listFiles('SET1')).map(each => each.padKey)).to.deep.equal(['C'])
    expect(await storage.listFiles('GONE')).to.deep.equal([])
    let error: unknown
    try {
      await storage.listFiles('BAD')
    } catch (caught) {
      error = caught
    }
    expect(error).to.be.instanceOf(TeamError)
  })

  it('sends a key’s audio as audio, and empties a set', async () => {
    const { storage, seen } = pads(() => new Response(null, { status: 204 }))
    await storage.addFile('SET1', 'C#', new Blob([new Uint8Array([1, 2, 3])]))
    await storage.trashFiles('SET1')
    expect(seen[0]).to.include({
      method: 'PUT',
      path: '/api/v2/libraries/lib%201/pads/SET1/files/C%23',
      type: 'audio/mpeg',
      body: 'blob:3',
    })
    expect(`${seen[1].method} ${seen[1].path}`).to.equal(
      'POST /api/v2/libraries/lib%201/pads/SET1/trash'
    )
  })

  it('reads a file as bytes or as a stream', async () => {
    const { storage, seen } = pads(() => new Response(new Uint8Array([9, 8, 7])))
    expect([...new Uint8Array(await storage.read('SET1:C'))]).to.deep.equal([9, 8, 7])
    const reader = (await storage.readStream('SET1:C')).getReader()
    expect([...((await reader.read()).value ?? [])]).to.deep.equal([9, 8, 7])
    expect(seen[0].path).to.equal('/api/v2/libraries/lib%201/pads/files/SET1%3AC')
  })

  it("is a church team's church's library, by the team's own path", async () => {
    const { storage, seen } = pads(() => Response.json([]), { team: 'team 1' })
    expect(await storage.listSets()).to.deep.equal([])
    expect(seen.map(each => `${each.method} ${each.path}`)).to.deep.equal([
      'GET /api/v2/teams/team%201/library/pads',
    ])
  })

  it('is the pad store of a space on Chordless (moved, or a church team), and of no other', () => {
    expect(serverPadsFor({})).to.equal(null)
    expect(serverPadsFor({ team: { id: 'drive-team', role: 'writer' } })).to.equal(null)
    expect(
      serverPadsFor({ server: { libraryId: 'lib', movedAt: '2026-11-25T10:00:00.000Z' } })
    ).to.be.instanceOf(LibraryPads)
    expect(
      serverPadsFor({ team: { id: 'team', role: 'writer', churchId: 'church' } })
    ).to.be.instanceOf(LibraryPads)
  })
})
