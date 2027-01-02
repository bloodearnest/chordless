import { expect } from '@open-wc/testing'
import { saveAccountName } from '../src/js/account/account-info.ts'
import { ApiUpdateRequired, callWorker, TeamError } from '../src/js/account/worker-call.ts'
import { churchClient } from '../src/js/spaces/church-client.ts'
import { ApiCompatibility, apiCompatibility } from '../src/js/sync/api-compatibility.ts'
import { UserError } from '../src/js/utils/errors.ts'

const { describe, it, afterEach } = window

describe('API compatibility', () => {
  const realFetch = window.fetch
  const current = { supported: [2], retired: [1] }
  const retired = { supported: [3], retired: [1, 2] }
  const request = {
    path: '/api/v2/account/setlists/batch',
    method: 'POST' as const,
    body: { ops: [] },
  }
  const connection = (fetch: typeof window.fetch) => ({ origin: location.origin, fetch })

  afterEach(() => {
    window.fetch = realFetch
    apiCompatibility.setRetired(false)
    localStorage.removeItem(apiCompatibility.key)
  })

  it('holds queued writes while checking and remembers an explicit retirement offline', async () => {
    let release!: (response: Response) => void
    let sent = 0
    let probe: Request | undefined
    window.fetch = (input, init) => {
      probe = new Request(input, init)
      return new Promise<Response>(resolve => {
        release = resolve
      })
    }
    apiCompatibility.start()
    expect(apiCompatibility.check()).to.equal(apiCompatibility.check())
    expect(probe?.cache).to.equal('no-store')
    expect(probe?.credentials).to.equal('omit')
    expect(probe?.url).to.equal(new URL('/api/compatibility', location.href).href)
    const attempt = callWorker(
      request,
      connection(async () => {
        sent++
        return Response.json({})
      })
    ).catch(error => error)
    await Promise.resolve()
    expect(sent).to.equal(0)
    release(Response.json(retired))
    expect(await attempt).to.be.instanceOf(UserError)
    expect(sent).to.equal(0)
    const reopened = new ApiCompatibility()
    reopened.start(false)
    expect(await reopened.canSync()).to.equal(false)
    window.fetch = async () => Response.json(current)
    await reopened.check()
    expect(await reopened.canSync()).to.equal(true)
    expect(localStorage.getItem(reopened.key)).to.equal(null)
  })

  it('does not change the last decision on a failed, unknown or contradictory reply', async () => {
    const api = new ApiCompatibility()
    for (const blocked of [false, true]) {
      api.setRetired(blocked)
      for (const reply of [
        null,
        {},
        { supported: [3], retired: [1] },
        { supported: [], retired: [2] },
        { supported: [2], retired: [2] },
        { supported: [3], retired: [2, -1] },
      ]) {
        window.fetch = async () => Response.json(reply)
        await api.check()
        expect(api.retired).to.equal(blocked)
      }
      for (const status of [200, 503]) {
        window.fetch = async () =>
          new Response(status === 200 ? 'bad' : JSON.stringify(retired), { status })
        await api.check()
        expect(api.retired).to.equal(blocked)
      }
      window.fetch = async () => {
        throw new TypeError('offline')
      }
      await api.check()
      expect(api.retired).to.equal(blocked)
    }
  })

  it('only the retirement code pauses sync mid-session, before another write can leave', async () => {
    let calls = 0
    const server = connection(async () =>
      Response.json({ error: ++calls === 1 ? 'Gone' : 'CLIENT_UPDATE_REQUIRED' }, { status: 410 })
    )
    expect(await callWorker(request, server).catch(error => error)).to.be.instanceOf(TeamError)
    expect(apiCompatibility.retired).to.equal(false)
    expect(await callWorker(request, server).catch(error => error)).to.be.instanceOf(UserError)
    expect(apiCompatibility.retired).to.equal(true)
    await callWorker(request, server).catch(() => {})
    expect(calls).to.equal(2)
  })

  for (const [name, attempt] of [
    ['account edit', () => saveAccountName('Ann')],
    ['public invite lookup', () => churchClient.lookupInvite('KXR7M2QD')],
  ] as const) {
    it(`recognises retirement during ${name} and prevents another request`, async () => {
      let calls = 0
      window.fetch = async () => {
        calls++
        return Response.json({ error: 'CLIENT_UPDATE_REQUIRED' }, { status: 410 })
      }
      expect(await attempt().catch(error => error)).to.be.instanceOf(ApiUpdateRequired)
      expect(apiCompatibility.retired).to.equal(true)
      expect(await attempt().catch(error => error)).to.be.instanceOf(ApiUpdateRequired)
      expect(calls).to.equal(1)
    })
  }

  it('still pauses this page when browser storage is unavailable', async () => {
    const own = Object.getOwnPropertyDescriptor(window, 'localStorage')
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('Storage blocked')
      },
    })
    try {
      const api = new ApiCompatibility()
      api.start(false)
      api.setRetired(true)
      expect(await api.canSync()).to.equal(false)
    } finally {
      if (own) Object.defineProperty(window, 'localStorage', own)
      else Reflect.deleteProperty(window, 'localStorage')
    }
  })

  it('ignores an older successful check that finishes after a refusal', async () => {
    window.fetch = async () => Response.json(current)
    const api = new ApiCompatibility()
    const checking = api.check()
    api.setRetired(true)
    await checking
    expect(api.retired).to.equal(true)
  })
})
