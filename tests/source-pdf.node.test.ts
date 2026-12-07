import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Space } from '../src/js/data-types.ts'
import {
  keepsSourcePdfs,
  type PendingPdfs,
  sendSourcePdfs,
  sourcePdfPath,
  uploadSourcePdf,
} from '../src/js/source-pdf.ts'
import type { WorkerConnection } from '../src/js/worker-call.ts'

const base = { name: 'S', createdDate: 'c', modifiedDate: 'm' }
const personal = { ...base, id: 'p', server: { libraryId: 'lib 1', movedAt: 'x' } } as Space
const church = { ...base, id: 'c', team: { id: 'team1', churchId: 'ch' } } as unknown as Space
const local = { ...base, id: 'l' } as Space

/** A connection that answers each call, and logs the calls */
function connecting(status = 200) {
  const calls: { url: string; method?: string; type?: string; size?: number }[] = []
  const connection: WorkerConnection = {
    origin: 'https://x.test',
    fetch: (async (url: URL, init: RequestInit) => {
      const body = init.body as Blob
      calls.push({
        url: String(url),
        method: init.method,
        type: (init.headers as Record<string, string>)['Content-Type'],
        size: body.size,
      })
      return new Response(JSON.stringify({ error: 'No such song' }), { status })
    }) as typeof fetch,
  }
  return { connection, calls }
}

describe('source PDFs', () => {
  it('has a route for a Personal space on the server and for a church, and none for a space on this device alone', () => {
    assert.equal(sourcePdfPath(personal, 'a/b'), '/api/libraries/lib%201/songs/a%2Fb/pdf')
    assert.equal(sourcePdfPath(church, 'u'), '/api/teams/team1/library/songs/u/pdf')
    assert.equal(sourcePdfPath(local, 'u'), null)
    assert.equal(keepsSourcePdfs(personal), true)
    assert.equal(keepsSourcePdfs(church), true)
    assert.equal(keepsSourcePdfs(local), false)
    assert.equal(keepsSourcePdfs(undefined), false)
    assert.equal(keepsSourcePdfs({ ...personal, readOnly: true }), false)
  })

  it('puts a PDF with its type and name, and says when there is nowhere to keep it', async () => {
    const { connection, calls } = connecting()
    assert.equal(await uploadSourcePdf(local, 'u', new ArrayBuffer(3), connection), false)
    assert.equal(calls.length, 0)
    assert.equal(
      await uploadSourcePdf(personal, 'u', new ArrayBuffer(3), connection, 'A.pdf'),
      true
    )
    assert.equal(await uploadSourcePdf(church, 'u', new ArrayBuffer(3), connection), true)
    assert.deepEqual(
      calls.map(call => [call.method, call.type, call.size]),
      [
        ['PUT', 'application/pdf', 3],
        ['PUT', 'application/pdf', 3],
      ]
    )
    assert.match(calls[0].url, /origin=import&name=A\.pdf$/)
    assert.doesNotMatch(calls[1].url, /name=/)
  })

  it('syncs first, then sends each, and leaves out of what waits only those sent', async () => {
    const pending: PendingPdfs = new Map([
      ['a', { pdf: new ArrayBuffer(1), name: 'a.pdf' }],
      ['b', { pdf: new ArrayBuffer(2), name: 'b.pdf' }],
    ])
    const order: string[] = []
    const { connection } = connecting()
    await sendSourcePdfs(personal, pending, async id => order.push(`sync ${id}`), connection)
    assert.deepEqual(order, ['sync p'])
    assert.equal(pending.size, 0)
  })

  it('keeps what waits when the server refuses, and sends nothing for no space, none waiting, or a local one', async () => {
    const pending: PendingPdfs = new Map([['a', { pdf: new ArrayBuffer(1), name: 'a.pdf' }]])
    const { connection: refusing } = connecting(404)
    await assert.rejects(
      sendSourcePdfs(church, pending, async () => {}, refusing),
      /No such song/
    )
    assert.equal(pending.size, 1)
    const synced: string[] = []
    const sync = async (id: string) => synced.push(id)
    await sendSourcePdfs(local, pending, sync, refusing)
    await sendSourcePdfs(undefined, pending, sync, refusing)
    await sendSourcePdfs(personal, new Map(), sync, refusing)
    assert.deepEqual(synced, [])
    assert.equal(pending.size, 1)
  })
})
