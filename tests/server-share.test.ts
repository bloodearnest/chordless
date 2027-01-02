import { expect } from '@open-wc/testing'
import { TeamError } from '../src/js/account/worker-call.ts'
import {
  createServerShare,
  findServerShare,
  stopServerShare,
} from '../src/js/share/server-share.ts'
import { guestShareId, pastedSetlistLink, setlistLink } from '../src/js/share/setlist-link.ts'

const { describe, it } = window

function worker(answer: (call: string, body: string) => Response) {
  const calls: string[] = []
  const connection = {
    origin: 'https://chordless.test',
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      const call = `${init?.method ?? 'GET'} ${url.pathname}${url.search}`
      calls.push(call)
      return answer(call, String(init?.body ?? ''))
    }) as typeof fetch,
  }
  return { calls, connection }
}

const share = { shareId: 'sh_aaaaaaaaaaaaaaaaaaaaaa', expiresAt: '2026-12-20T23:59:59.999Z' }

describe('a share link of a space stored on Chordless', () => {
  it('adds guest access to the stable setlist address and preserves it when pasted', () => {
    const origin = 'https://chordless.app'
    const team = setlistLink(origin, 'set-1')
    const guest = setlistLink(origin, 'set-1', share.shareId)
    expect(team).to.equal(`${origin}/setlist/set-1`)
    expect(guest).to.equal(`${team}#${share.shareId}`)
    expect(guestShareId(pastedSetlistLink(` ${guest} `, origin)?.hash ?? '')).to.equal(
      share.shareId
    )
    expect(pastedSetlistLink('/s/legacy#key', origin)?.hash).to.equal('#key')
    expect(pastedSetlistLink('https://other.test/setlist/set-1', origin)).to.equal(null)
    expect(pastedSetlistLink('/join/code', origin)).to.equal(null)
    expect(pastedSetlistLink(' ', origin)).to.equal(null)
    expect(pastedSetlistLink('https://[malformed', origin)).to.equal(null)
  })

  it('finds the setlist’s share, and none when there is none', async () => {
    const some = worker(() => Response.json(share))
    expect(await findServerShare(some.connection, 'set 1')).to.deep.equal(share)
    expect(some.calls).to.deep.equal(['GET /api/v2/shares?setlistId=set+1'])
    const none = worker(() => Response.json({ error: 'None' }, { status: 404 }))
    expect(await findServerShare(none.connection, 'set')).to.equal(null)
    const down = worker(() => Response.json({ error: 'Down' }, { status: 500 }))
    let error: unknown
    try {
      await findServerShare(down.connection, 'set')
    } catch (caught) {
      error = caught
    }
    expect(error).to.be.instanceOf(TeamError)
  })

  it('makes a share, and takes the one that is there when another device made it first', async () => {
    const made = worker(() => Response.json(share, { status: 201 }))
    expect(await createServerShare(made.connection, 'set')).to.deep.equal(share)
    expect(made.calls).to.deep.equal(['POST /api/v2/shares'])
    const raced = worker(call =>
      call.startsWith('POST')
        ? Response.json({ error: 'Already' }, { status: 409 })
        : Response.json(share)
    )
    expect(await createServerShare(raced.connection, 'set')).to.deep.equal(share)
    // (a conflict with nothing there after all, and any other refusal, is an error)
    for (const status of [409, 403]) {
      const refused = worker(call =>
        call.startsWith('POST')
          ? Response.json({ error: 'No' }, { status })
          : Response.json({ error: 'None' }, { status: 404 })
      )
      let error: unknown
      try {
        await createServerShare(refused.connection, 'set')
      } catch (caught) {
        error = caught
      }
      expect(error).to.be.instanceOf(TeamError)
    }
  })

  it('stops a share by its id', async () => {
    const stopped = worker(() => new Response(null, { status: 204 }))
    await stopServerShare(stopped.connection, 'sh_aaaaaaaaaaaaaaaaaaaaaa')
    expect(stopped.calls).to.deep.equal(['DELETE /api/v2/shares/sh_aaaaaaaaaaaaaaaaaaaaaa'])
  })
})
