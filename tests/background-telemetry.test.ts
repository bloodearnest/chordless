import { expect } from '@open-wc/testing'
import { requestDelivery } from '../src/js/sync/background-setlists.ts'
import { backgroundStatus } from '../src/js/sync/background-status.ts'
import {
  BackgroundStats,
  mirrorReports,
  observeBackground,
} from '../src/js/telemetry/background.ts'
import { redact } from '../worker/src/telemetry.ts'

const { describe, it, afterEach } = window

describe('background reports', () => {
  afterEach(() => mirrorReports(false))
  it('keeps sync working when storage is blocked or the device is offline', async () => {
    await mirrorReports(false)
    const open = caches.open
    let worked = 0
    let reports = 0
    const run = () =>
      observeBackground(
        'refresh',
        false,
        false,
        async () => {
          worked++
        },
        async () => {
          reports++
          return new Response()
        }
      )
    try {
      caches.open = async () => {
        throw Error('blocked')
      }
      await mirrorReports(true)
      await run()
    } finally {
      caches.open = open
    }
    await mirrorReports(true)
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    try {
      await run()
    } finally {
      Reflect.deleteProperty(navigator, 'onLine')
    }
    expect(worked).to.equal(2)
    expect(reports).to.equal(0)
  })
  it('reports only fixed fields through the OTLP collector and links the wake to the result', async () => {
    await mirrorReports(true)
    const sent: string[] = []
    const paths: string[] = []
    await observeBackground(
      'refresh',
      true,
      false,
      async stats => {
        stats.charts = 3
        stats.candidates = 4
        stats.setlists = 9
        stats.skip('charts')
      },
      async (path, init) => {
        sent.push(String(init?.body))
        paths.push(String(path))
        return new Response()
      }
    )
    expect(sent).to.have.length(2)
    expect(paths).to.deep.equal(Array(2).fill('/api/otlp/v1/traces'))
    const spans = sent.map(body => {
      const clean = redact(JSON.parse(body))
      expect(clean).to.exist
      return JSON.parse(JSON.stringify(clean)).resourceSpans[0].scopeSpans[0].spans[0]
    })
    const run = spans.find(span => span.name === 'chordless.background.run')
    const wake = spans.find(span => span.name === 'chordless.background.wake')
    expect(run.traceId).to.equal(wake.traceId)
    expect(run.parentSpanId).to.equal(wake.spanId)
    expect(run.attributes).to.deep.include.members([
      { key: 'chordless.background.setlists', value: { intValue: 9 } },
      { key: 'chordless.background.charts', value: { intValue: 3 } },
      { key: 'chordless.background.outcome', value: { stringValue: 'partial' } },
    ])
    const stats = new BackgroundStats()
    expect(stats.outcome()).to.equal('ok')
    stats.skip('visible')
    expect(stats.outcome()).to.equal('skipped')
    stats.setlists = 1
    expect(stats.outcome()).to.equal('partial')
  })
  it('honours opt out before and during a run, and dropping reports never changes retries', async () => {
    const sent: string[] = []
    const fail: typeof fetch = async (_, init) => {
      sent.push(String(init?.body))
      throw Error('offline')
    }
    await mirrorReports(false)
    await observeBackground('upload', false, false, async () => {}, fail)
    expect(sent).to.be.empty
    await mirrorReports(true)
    const error = Error('secret chart text')
    let caught: unknown
    try {
      await observeBackground(
        'upload',
        false,
        false,
        async () => {
          throw error
        },
        fail
      )
    } catch (e) {
      caught = e
    }
    expect(caught).to.equal(error)
    expect(sent).to.have.length(2)
    expect(sent.join()).not.to.contain(error.message)
    expect(sent.join()).to.contain('"chordless.background.retry_requested","value":{"intValue":1}')
    sent.length = 0
    await observeBackground('upload', false, true, () => mirrorReports(false), fail)
    expect(sent.join()).not.to.contain('chordless.background.run')
  })
})

describe('background sync on This device', () => {
  it('distinguishes available, scheduled, denied, signed out, unsupported and unreadable registrations', async () => {
    const delivery = {
      account: 'owner',
      authUpdatedAt: 'now',
      spaceId: 'own',
      teamId: null,
      libraryId: 'lib',
    }
    const tags: string[] = ['unrelated']
    const sync = {
      getTags: async () => tags,
      register: async (tag: string) => {
        tags.push(tag)
      },
    }
    const manager = async () => ({ sync, periodicSync: sync })
    const allowed = async () => 'granted'
    const auth = async () => ({ updated_at: 'now' })
    const spaces = async () => [
      {
        id: 'own',
        name: 'Personal',
        createdDate: '',
        modifiedDate: '',
        server: { libraryId: 'lib', movedAt: '' },
      },
    ]
    const status = () => backgroundStatus(manager, allowed, auth, spaces)
    expect((await backgroundStatus(async () => undefined)).state).to.equal('unsupported')
    expect((await backgroundStatus(manager, allowed, async () => undefined)).state).to.equal(
      'signed-out'
    )
    expect((await backgroundStatus(manager, async () => 'denied', auth, spaces)).state).to.equal(
      'off'
    )
    expect(
      (
        await backgroundStatus(
          async () => {
            throw Error()
          },
          allowed,
          auth,
          spaces
        )
      ).state
    ).to.equal('unknown')
    expect(
      (
        await backgroundStatus(
          manager,
          async () => {
            throw Error()
          },
          auth,
          spaces
        )
      ).state
    ).to.equal('unknown')
    await requestDelivery({ ...delivery, authUpdatedAt: 'old' }, manager)
    await requestDelivery({ ...delivery, libraryId: 'elsewhere' }, manager)
    await requestDelivery({ ...delivery, spaceId: 'gone' }, manager)
    expect((await status()).state).to.equal('available')
    await requestDelivery(delivery, manager)
    expect((await status()).state).to.equal('enabled')
    const permissions: string[] = []
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: async ({ name }: { name: string }) => {
          permissions.push(name)
          return { state: 'granted' }
        },
      },
    })
    try {
      expect((await backgroundStatus(manager, undefined, auth, spaces)).state).to.equal('enabled')
      expect(permissions).to.have.members(['background-sync', 'periodic-background-sync'])
    } finally {
      Reflect.deleteProperty(navigator, 'permissions')
    }
    expect(
      (await backgroundStatus(async () => ({ periodicSync: sync }), allowed, auth, spaces)).detail
    ).to.contain('browser chooses')
    expect(
      (await backgroundStatus(async () => ({ sync }), allowed, auth, spaces)).detail
    ).to.contain('upload is scheduled')
  })
})
