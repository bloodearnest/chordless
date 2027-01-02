import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { WorkerConnection } from '../src/js/account/worker-call.ts'
import type { Space } from '../src/js/data-types.ts'
import { importRoot, keepOnServer, type StagedPdfs, stagePdf } from '../src/js/import/stage-pdf.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { measure as m, melodyOf } from './score-build.ts'

const base = { name: 'S', createdDate: 'c', modifiedDate: 'm' }
const personal = { ...base, id: 'p', server: { libraryId: 'lib 1', movedAt: 'x' } } as Space
const church = { ...base, id: 'c', team: { id: 'team1', churchId: 'ch' } } as unknown as Space
const local = { ...base, id: 'l' } as Space

const xml = writeMusicXml(melodyOf('Holy', [m(1, ['C4:1:Ho-', 'D4:1:ly', 'E4:1:is', 'F4:1:He'])]))

/** A connection that answers each call with `answer` (or the status), and logs the calls */
function connecting(answer: unknown, status = 200) {
  const calls: { url: string; method?: string; type?: string; size?: number }[] = []
  const connection: WorkerConnection = {
    origin: 'https://x.test',
    fetch: (async (url: URL, init: RequestInit) => {
      const body = init.body as Blob | undefined
      calls.push({
        url: String(url),
        method: init.method,
        type: (init.headers as Record<string, string>)['Content-Type'],
        size: body?.size,
      })
      return new Response(JSON.stringify(answer), { status })
    }) as typeof fetch,
  }
  return { connection, calls }
}

describe('staging a PDF', () => {
  it('has a route for a Personal space on the server and for a church, and none for a space on this device alone or one that is read only', () => {
    assert.equal(importRoot(personal)?.name, '/api/v2/libraries/lib%201/songs')
    assert.equal(importRoot(church)?.name, '/api/v2/teams/team1/library/songs')
    assert.equal(importRoot(local), null)
    assert.equal(importRoot(undefined), null)
    assert.equal(importRoot({ ...personal, readOnly: true }), null)
  })

  it('sends the PDF and gives back what the Worker read: the lead sheet as a score, and what the PDF says of itself', async () => {
    const { connection, calls } = connecting({
      stageId: 'abc-123',
      musicxml: xml,
      text: { title: 'Holy', textTitle: 'Holy Holy', key: 'C', ccli: '123' },
    })
    const staged = await stagePdf(personal, new ArrayBuffer(4), 'Holy.pdf', connection)
    assert.equal(staged.stageId, 'abc-123')
    assert.equal(staged.score?.measures.length, 1)
    assert.deepEqual(staged.chart, {
      filename: 'Holy.pdf',
      title: 'Holy',
      textTitle: 'Holy Holy',
      key: 'C',
      tempo: null,
      time: null,
      ccli: '123',
    })
    assert.deepEqual(
      calls.map(call => [call.method, call.type, call.size]),
      [['POST', 'application/pdf', 4]]
    )
    assert.equal(calls[0].url, 'https://x.test/api/v2/libraries/lib%201/import/pdfs?name=Holy.pdf')
  })

  it('gives no score for a PDF with no lead sheet, and sends no name where there is none', async () => {
    const { connection, calls } = connecting({
      stageId: 'x',
      musicxml: null,
      text: { title: 'T', textTitle: null, key: null, ccli: null },
    })
    const staged = await stagePdf(church, new ArrayBuffer(1), '', connection)
    assert.equal(staged.score, null)
    assert.equal('textTitle' in staged.chart, false)
    assert.equal(calls[0].url, 'https://x.test/api/v2/teams/team1/library/import/pdfs')
  })

  it('refuses where the space has nowhere to keep it, and passes the Worker’s refusal on', async () => {
    const { connection, calls } = connecting({ error: 'The PDF is too large' }, 413)
    await assert.rejects(stagePdf(local, new ArrayBuffer(1), 'a.pdf', connection), /does not keep/)
    assert.equal(calls.length, 0)
    await assert.rejects(stagePdf(personal, new ArrayBuffer(1), 'a.pdf', connection), /too large/)
  })
})

describe('keeping an import on the server', () => {
  it('syncs first, then moves each to its song, and takes out of what waits only those moved', async () => {
    const waiting: StagedPdfs = new Map([
      ['a/1', 's1'],
      ['b', 's2'],
    ])
    const order: string[] = []
    const { connection, calls } = connecting({ sizeBytes: 1 })
    await keepOnServer(personal, waiting, async id => order.push(`sync ${id}`), connection)
    assert.deepEqual(order, ['sync p'])
    assert.equal(waiting.size, 0)
    assert.deepEqual(
      calls.map(call => [call.method, call.url]),
      [
        ['PUT', 'https://x.test/api/v2/libraries/lib%201/songs/a%2F1/pdf?stage=s1&origin=import'],
        ['PUT', 'https://x.test/api/v2/libraries/lib%201/songs/b/pdf?stage=s2&origin=import'],
      ]
    )
  })

  it('takes the PDF of a song that waited to be imported from where it waits', async () => {
    const { connection, calls } = connecting({})
    const waiting: StagedPdfs = new Map([['song-1', { import: '01WAITING' }]])
    await keepOnServer(personal, waiting, async () => {}, connection)
    assert.deepEqual(
      calls.map(({ url, method }) => `${method} ${url}`),
      [
        'PUT https://x.test/api/v2/libraries/lib%201/songs/song-1/pdf?import=01WAITING&origin=import',
      ]
    )
    assert.equal(waiting.size, 0)
  })

  it('keeps what waits when the server refuses, and does nothing for no space or a local one, and still syncs where none waits', async () => {
    const waiting: StagedPdfs = new Map([['a', 's1']])
    const { connection: refusing } = connecting({ error: 'No such staged PDF' }, 404)
    await assert.rejects(
      keepOnServer(church, waiting, async () => {}, refusing),
      /No such staged PDF/
    )
    assert.equal(waiting.size, 1)
    // (a sync that fails sends nothing, and leaves them waiting)
    const { connection: quiet, calls } = connecting({})
    await assert.rejects(
      keepOnServer(personal, waiting, async () => Promise.reject(new Error('offline')), quiet),
      /offline/
    )
    assert.equal(calls.length, 0)
    assert.equal(waiting.size, 1)
    const synced: string[] = []
    const sync = async (id: string) => synced.push(id)
    await keepOnServer(local, waiting, sync, refusing)
    await keepOnServer(undefined, waiting, sync, refusing)
    assert.deepEqual(synced, [])
    await keepOnServer(personal, new Map(), sync, refusing)
    assert.deepEqual(synced, ['p'])
    assert.equal(waiting.size, 1)
  })
})
