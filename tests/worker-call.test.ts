/**
 * A call to the Worker (src/js/worker-call.ts): no token of the page's own (the session cookie goes by itself), and
 * a refusal as from no one is a sign-out only when the session has ended.
 */
import { expect } from '@open-wc/testing'
import {
  callWorker,
  SignedOutError,
  TeamError,
  type WorkerConnection,
} from '../src/js/worker-call.ts'

const { describe, it } = window

describe('callWorker', () => {
  const answering = (
    status: number,
    body: object,
    signedOut?: () => Promise<boolean>
  ): { connection: WorkerConnection; sent: Request[] } => {
    const sent: Request[] = []
    return {
      sent,
      connection: {
        origin: 'https://chordless.test',
        fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
          sent.push(new Request(String(input), init))
          return Response.json(body, { status })
        }) as typeof fetch,
        signedOut,
      },
    }
  }
  const failure = (work: Promise<unknown>) =>
    work.then(
      () => null,
      (error: unknown) => error
    )

  it('sends no token, and the body as JSON', async () => {
    const { connection, sent } = answering(200, { ok: true })
    await callWorker({ method: 'POST', path: '/api/x', body: { a: 1 } }, connection)
    expect(sent[0].headers.get('Authorization')).to.equal(null)
    expect(sent[0].headers.get('Content-Type')).to.equal('application/json')
    expect(await sent[0].json()).to.deep.equal({ a: 1 })
  })

  it('is signed out when the Worker refuses it as from no one and the session has ended', async () => {
    let asked = 0
    const { connection } = answering(401, { error: 'Sign in first' }, async () => {
      asked++
      return true
    })
    const error = await failure(callWorker({ path: '/api/x' }, connection))
    expect(error).to.be.instanceOf(SignedOutError)
    expect((error as SignedOutError).status).to.equal(401)
    expect(asked).to.equal(1)
  })

  it('is the Worker’s own refusal when the session has not ended, or nothing can say', async () => {
    for (const signedOut of [async () => false, undefined]) {
      const { connection } = answering(401, { error: 'Sign in first' }, signedOut)
      const error = await failure(callWorker({ path: '/api/x' }, connection))
      expect(error).to.be.instanceOf(TeamError)
      expect(error).not.to.be.instanceOf(SignedOutError)
      expect((error as Error).message).to.equal('Sign in first')
    }
  })

  it('is not made when this device is not signed in', async () => {
    const { connection, sent } = answering(200, { ok: true })
    const error = await failure(
      callWorker({ path: '/api/x' }, { ...connection, signedIn: async () => false })
    )
    expect((error as Error).message).to.include('Not authenticated')
    expect(sent).to.have.length(0)
    await callWorker({ path: '/api/x' }, { ...connection, signedIn: async () => true })
    expect(sent).to.have.length(1)
  })

  it('does not ask about the session for any other refusal', async () => {
    let asked = 0
    const { connection } = answering(403, { error: 'Not a member' }, async () => {
      asked++
      return true
    })
    const error = await failure(
      callWorker({ path: '/api/x' }, connection, (reason, status) => `${reason} (${status})`)
    )
    expect((error as Error).message).to.equal('Not a member (403)')
    expect(asked).to.equal(0)
  })

  it('asks nothing of the Worker, and says so, when the connection says nobody is signed in', async () => {
    const { connection, sent } = answering(200, {})
    connection.signedIn = async () => false
    let error: unknown
    await callWorker({ path: '/api/anything' }, connection).catch(caught => {
      error = caught
    })
    expect((error as Error).message).to.contain('Not authenticated')
    expect(sent).to.have.length(0)
  })
})
