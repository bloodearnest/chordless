/** Calls to the Worker by the names of their routes (src/js/account/call-api.ts), and reading what it answers (api-answer.ts) */
import { expect } from '@open-wc/testing'
import { answerOf, refusalOf } from '../src/js/account/api-answer.ts'
import { callApi, requestApi } from '../src/js/account/call-api.ts'
import { TeamError, type WorkerConnection } from '../src/js/account/worker-call.ts'

const { describe, it } = window

function answering(respond: () => Response): { connection: WorkerConnection; sent: Request[] } {
  const sent: Request[] = []
  return {
    sent,
    connection: {
      origin: 'https://chordless.test',
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        sent.push(new Request(String(input), init))
        return respond()
      }) as typeof fetch,
    },
  }
}

describe('callApi', () => {
  it('fills in the address, safe whatever is in it, and gives back what is answered', async () => {
    const { connection, sent } = answering(() => Response.json({ id: 'e', chordpro: '{title: A}' }))
    const answer = await callApi(
      'GET /api/v2/libraries/{scopeId}/songs/{songId}/history/{entryId}',
      { params: { scopeId: 'a/b', songId: '../c?d', entryId: 'é#' } },
      connection
    )
    expect(answer.chordpro).to.equal('{title: A}')
    expect(sent[0].method).to.equal('GET')
    expect(sent[0].url).to.equal(
      'https://chordless.test/api/v2/libraries/a%2Fb/songs/..%2Fc%3Fd/history/%C3%A9%23'
    )
  })

  it('says a list once for each, and nothing for what is not given', async () => {
    const { connection, sent } = answering(() => Response.json({ import: {} }))
    await callApi(
      'POST /api/v2/song-imports/files',
      {
        query: { lacks: ['chart', 'sheet'], title: 'A & B', name: undefined },
        body: new Blob(['x']),
      },
      connection
    )
    expect(new URL(sent[0].url).search).to.equal('?lacks=chart&lacks=sheet&title=A+%26+B')
  })

  it('is nothing where the Worker answers with nothing', async () => {
    const { connection, sent } = answering(() => new Response(null, { status: 204 }))
    const params = { shareId: 'sh_1' }
    expect(await callApi('DELETE /api/v2/shares/{shareId}', { params }, connection)).to.equal(
      undefined
    )
    expect(sent[0].method).to.equal('DELETE')
  })

  it('throws a refusal, with the reason', async () => {
    const { connection } = answering(() =>
      Response.json({ error: 'No such share' }, { status: 404 })
    )
    const error = await callApi(
      'GET /api/v2/shares',
      { query: { setlistId: 'a' } },
      connection
    ).then(
      () => null,
      (error: unknown) => error
    )
    expect(error).to.be.instanceOf(TeamError)
    expect((error as TeamError).message).to.equal('No such share')
  })

  it('gives the response back where its headers are wanted, one with nothing new too', async () => {
    const { connection, sent } = answering(
      () => new Response(null, { status: 304, headers: { ETag: '"2"' } })
    )
    const response = await requestApi(
      'GET /api/v2/account/setlists',
      { headers: { 'If-None-Match': '"2"' }, allowNotModified: true },
      connection
    )
    expect(response.status).to.equal(304)
    expect(sent[0].headers.get('If-None-Match')).to.equal('"2"')
  })
})

describe('reading an answer', () => {
  it('keeps what this version of the app does not know', async () => {
    const said = { shareId: 'sh_1', expiresAt: 'later', new: { of: 'a newer Worker' } }
    expect(await answerOf('GET /api/v2/shares', Response.json(said))).to.deep.equal(said)
  })

  it('is the reasons a refusal gives, and nothing where it gives none', async () => {
    const said = { error: 'invalid_code', reason: 'wrong', other: 1 }
    expect(await refusalOf(Response.json(said))).to.deep.equal({
      error: 'invalid_code',
      reason: 'wrong',
    })
    for (const response of [
      new Response('oops'),
      Response.json(null),
      Response.json({ error: 1 }),
      new Response(null),
    ])
      expect(await refusalOf(response)).to.deep.equal({})
  })
})
