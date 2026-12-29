/**
 * Team spaces on this device: the Worker's routes as the page calls them (team-client.ts), which
 * backend a space is reached through (space-storage.ts), and sharing and joining (team-spaces.ts).
 * The Worker is a fetch that answers from a table, and the service worker that keeps the sign-in
 * a fake one (fake-auth-worker.ts).
 */

import { expect } from '@open-wc/testing'
import { TeamError } from '../src/js/account/worker-call.ts'
import { cleanLicence } from '../src/js/chart/ccli-licence.ts'
import type { Space } from '../src/js/data-types.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/spaces/default-space.ts'
import { createSpace, deleteSpace, getSpaceById, updateSpace } from '../src/js/spaces/space.ts'
import { outranks } from '../src/js/spaces/team-roles.ts'
import { inviteLink, learnOfMove } from '../src/js/spaces/team-spaces.ts'
import { isTeamMember } from '../src/js/storage/space-storage.ts'
import { type FakeAuthWorker, installFakeAuthWorker, sessionFor } from './fake-auth-worker.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

/** An ID token that ends in an hour (the signature is never checked by the page) */
const ID_TOKEN = (() => {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const exp = Math.floor(Date.now() / 1000) + 3600
  return `${encode({ alg: 'RS256' })}.${encode({ exp })}.signature`
})()

type Request = { method: string; path: string; headers: Headers; body?: unknown }

describe('team spaces on this device', () => {
  let worker: FakeAuthWorker
  let uninstallWorker: () => void
  const realFetch = window.fetch
  let requests: Request[]
  /** What the Worker answers: by "METHOD /path" */
  let routes: Record<string, (request: Request) => Response>
  const made: string[] = []
  let before: string | null

  const json = (body: unknown, status = 200) => Response.json(body, { status })
  const unique = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`

  /** A space on this device, deleted at the end of the test */
  async function space(name: string, updates: Partial<Space> = {}): Promise<Space> {
    const created = await createSpace(unique(name))
    made.push(created.id)
    return updates ? updateSpace(created.id, updates) : created
  }

  beforeEach(() => {
    ;({ worker, uninstall: uninstallWorker } = installFakeAuthWorker())
    worker.stored = {
      blob: 'the-blob',
      metadata: {
        id_token: ID_TOKEN,
        session: sessionFor(ID_TOKEN),
        scope: 'openid email profile',
      },
      updated_at: new Date().toISOString(),
    }
    before = getDefaultSpaceId()
    requests = []
    routes = {}
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), window.location.origin)
      const request: Request = {
        method: init?.method ?? 'GET',
        path: url.pathname + url.search,
        headers: new Headers(init?.headers),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      }
      requests.push(request)
      const route = routes[`${request.method} ${url.pathname}`]
      return route ? route(request) : json({ error: 'no such route' }, 404)
    }) as typeof fetch
  })

  afterEach(async () => {
    window.fetch = realFetch
    uninstallWorker()
    // (a space the test left or stopped sharing is gone already)
    for (const id of made.splice(0)) await deleteSpace(id).catch(() => {})
    setDefaultSpaceId(before)
  })

  describe('a team that moved into its church while the device was away', () => {
    const moved = new TeamError(
      'This team has moved to its church on Chordless: update the app to carry on',
      410
    )

    it('is learned of when the Worker says so, and the space is then the church’s', async () => {
      const drive = await space('Moving', { team: { id: 'space-mmmm1111', role: 'writer' } })
      let asked = 0
      const church = await learnOfMove(drive, moved, async () => {
        asked++
        await updateSpace(drive.id, {
          team: { id: 'space-mmmm1111', role: 'writer', churchId: 'c' },
        })
      })
      expect(asked).to.equal(1)
      expect(church?.team?.churchId).to.equal('c')
    })

    it('is not taken for another failure, and is left as it was if the check did not make it the church’s', async () => {
      const drive = await space('Staying', { team: { id: 'space-mmmm2222', role: 'writer' } })
      let asked = 0
      const check = async () => void asked++
      expect(await learnOfMove(drive, new Error('offline'), check)).to.equal(null)
      expect(await learnOfMove(drive, 'a string', check)).to.equal(null)
      expect(asked).to.equal(0)
      expect(await learnOfMove(drive, moved, check)).to.equal(null)
      expect(asked).to.equal(1)
    })
  })

  describe('a team’s member', () => {
    it('is anyone in a team but its owner', () => {
      expect(isTeamMember(undefined)).to.equal(false)
      expect(isTeamMember({})).to.equal(false)
      expect(isTeamMember({ team: { id: 't', role: 'owner' } })).to.equal(false)
      for (const role of ['admin', 'writer', 'reader'] as const) {
        expect(isTeamMember({ team: { id: 't', role } })).to.equal(true)
      }
    })

    it('has no space to ask about when there is none', async () => {
      expect(await getSpaceById(null)).to.equal(undefined)
      expect(await getSpaceById('no-such-space')).to.equal(undefined)
    })
  })

  it('tidies a licence number without judging it', () => {
    expect(cleanLicence(undefined)).to.equal('')
    expect(cleanLicence('#2345678')).to.equal('2345678')
    expect(cleanLicence('CCLI 98 76 54')).to.equal('987654')
    expect(cleanLicence('AB-12')).to.equal('AB-12')
  })

  describe('who acts on whom', () => {
    it('is only on those below: an admin on writers and readers, the owner on everyone else', () => {
      expect(outranks('owner', 'admin')).to.equal(true)
      expect(outranks('admin', 'writer')).to.equal(true)
      expect(outranks('admin', 'admin')).to.equal(false)
      expect(outranks('admin', 'owner')).to.equal(false)
      expect(outranks('reader', 'reader')).to.equal(false)
    })

    it('has the invite link hold the space and the code in the path', () => {
      expect(inviteLink('https://chordless.app', 'space-1', 'code')).to.equal(
        'https://chordless.app/join/space-1/code'
      )
    })
  })
})
