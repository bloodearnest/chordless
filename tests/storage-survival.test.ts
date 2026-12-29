/**
 * What the app keeps on a device from one launch to the next (src/js/app/storage-survival.ts): the
 * check that was made for a Safari web app that was reported to open as a first use every time.
 */
import { expect } from '@open-wc/testing'
import { trace } from '@opentelemetry/api'
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace'
import {
  checkLaunch,
  launchReport,
  type SurvivalEnvironment,
} from '../src/js/app/storage-survival.ts'
import { setTelemetryPreference } from '../src/js/settings/preferences.ts'
import {
  launchAttributes,
  reportLaunch,
  sessionCookieValid,
  shouldAskCookie,
} from '../src/js/telemetry/launch.ts'
import { deleteDatabase } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

/** A localStorage of its own, which a test can "clear" as a browser might */
function fakeStorage() {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  }
}

describe('checking what a launch kept', () => {
  let storage = fakeStorage()
  let at = Date.parse('2026-11-01T10:00:00Z')

  const launch = (over: Partial<SurvivalEnvironment> = {}) => {
    at += 3_600_000
    return checkLaunch({
      storage,
      indexedDB,
      now: () => new Date(at),
      persisted: async () => false,
      controlled: () => true,
      cacheCount: async () => 2,
      ...over,
    })
  }

  beforeEach(async () => {
    storage = fakeStorage()
    at = Date.parse('2026-11-01T10:00:00Z')
    await deleteDatabase('chordless-launch')
  })
  afterEach(async () => {
    await deleteDatabase('chordless-launch')
  })

  it('finds nothing at a first launch, and counts it', async () => {
    const report = await launch()
    expect(report.localStorage).to.equal('new')
    expect(report.indexedDb).to.equal('new')
    expect(report.launches).to.equal(1)
    expect(report.previous).to.equal(null)
  })

  it('finds the last launch in both stores at the next, and counts on', async () => {
    const first = await launch()
    const second = await launch()
    expect(second.localStorage).to.equal('kept')
    expect(second.indexedDb).to.equal('kept')
    expect(second.launches).to.equal(2)
    expect(second.firstSeen).to.equal(first.firstSeen)
    expect(second.previous).to.equal(new Date(at - 3_600_000).toISOString())
    expect((await launch()).launches).to.equal(3)
  })

  it('says which store was cleared, and keeps the count from the other', async () => {
    await launch()
    await launch()
    storage.map.clear()
    const report = await launch()
    expect(report.localStorage).to.equal('new')
    expect(report.indexedDb).to.equal('kept')
    expect(report.launches).to.equal(3)
  })

  it('starts again, with a new first day, when both were cleared', async () => {
    await launch()
    storage.map.clear()
    await deleteDatabase('chordless-launch')
    const report = await launch()
    expect(report.localStorage).to.equal('new')
    expect(report.indexedDb).to.equal('new')
    expect(report.launches).to.equal(1)
    expect(report.firstSeen).to.equal(new Date(at).toISOString())
  })

  it('takes a damaged marker for none', async () => {
    storage.setItem('chordless:launch', '{"launches":"many"')
    expect((await launch()).localStorage).to.equal('new')
  })

  it('says a store is unavailable where it cannot be read', async () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    const report = await launch({ storage: blocked, indexedDB: null })
    expect(report.localStorage).to.equal('unavailable')
    expect(report.indexedDb).to.equal('unavailable')
    expect(report.launches).to.equal(1)
  })

  it('says a store is unavailable where the browser has none', async () => {
    const report = await launch({ storage: null })
    expect(report.localStorage).to.equal('unavailable')
    expect(report.indexedDb).to.equal('new')
  })

  it('reports what the browser says of persistence, the service worker and the caches', async () => {
    const report = await launch({ persisted: async () => null, cacheCount: async () => null })
    expect(report.persisted).to.equal(null)
    expect(report.caches).to.equal(null)
    expect(report.controlled).to.equal(true)
  })
})

describe('the launch report as a span', () => {
  const report = {
    localStorage: 'kept',
    indexedDb: 'new',
    launches: 4,
    firstSeen: '2026-10-30T10:00:00.000Z',
    previous: '2026-11-01T09:00:00.000Z',
    persisted: false,
    controlled: true,
    caches: 3,
  } as const
  const now = new Date('2026-11-01T10:00:00.000Z')

  it('has counts, times and yes or no, and flags a first launch', () => {
    expect(launchAttributes(report, true, now)).to.deep.equal({
      'chordless.storage.local': 'kept',
      'chordless.storage.indexeddb': 'new',
      'chordless.storage.launches': 4,
      'chordless.storage.first_seen_days': 2,
      'chordless.storage.fresh': false,
      'chordless.storage.controlled': true,
      'chordless.storage.previous_s': 3600,
      'chordless.storage.persisted': false,
      'chordless.storage.caches': 3,
      'chordless.storage.signed_in_record': true,
      'chordless.storage.evicted': false,
    })
    expect(launchAttributes({ ...report, launches: 1, previous: null }, null, now)).to.include({
      'chordless.storage.fresh': true,
    })
  })

  it('says the sign-in was evicted only when the cookie is valid and the record is gone', () => {
    const evicted = (signedIn: boolean | null, cookie: boolean | null) =>
      launchAttributes(report, signedIn, now, cookie)['chordless.storage.evicted']
    expect(evicted(false, true)).to.equal(true)
    expect(evicted(false, false)).to.equal(false)
    expect(evicted(false, null)).to.equal(false)
    expect(evicted(true, true)).to.equal(false)
    expect(evicted(null, true)).to.equal(false)
    expect(launchAttributes(report, false, now, true)).to.include({
      'chordless.storage.cookie_valid': true,
    })
    expect(launchAttributes(report, false, now)).to.not.have.property(
      'chordless.storage.cookie_valid'
    )
  })

  it('asks about the cookie only for a device with no sign-in and a store that lost its marker', () => {
    expect(shouldAskCookie(report, false)).to.equal(true) // (indexeddb is 'new')
    expect(shouldAskCookie({ ...report, indexedDb: 'kept' }, false)).to.equal(false)
    expect(shouldAskCookie({ ...report, localStorage: 'new' }, false)).to.equal(true)
    expect(shouldAskCookie(report, true)).to.equal(false)
    expect(shouldAskCookie(report, null)).to.equal(false)
  })

  it('leaves out what is not known', () => {
    const attributes = launchAttributes(
      { ...report, previous: null, persisted: null, caches: null },
      null,
      now
    )
    for (const name of ['previous_s', 'persisted', 'caches', 'signed_in_record']) {
      expect(attributes).to.not.have.property(`chordless.storage.${name}`)
    }
  })
})

/** An IndexedDB that goes wrong in one way, to see that each is taken for a store that cannot be used */
function brokenFactory(fault: string): IDBFactory {
  return {
    open() {
      if (fault === 'throws') throw new Error('no databases')
      const request = {
        result: {
          createObjectStore: () => undefined,
          close: () => undefined,
          transaction: () => {
            if (fault === 'transaction') throw new Error('closing')
            const tx: Record<string, unknown> = {
              objectStore: () => ({
                get: () => {
                  const get: Record<string, unknown> = {}
                  queueMicrotask(() => {
                    if (fault === 'get') (get.onerror as () => void)?.()
                    else (get.onsuccess as () => void)?.()
                  })
                  return get
                },
                put: () => {
                  queueMicrotask(() => {
                    if (fault === 'abort') (tx.onabort as () => void)?.()
                    else (tx.onerror as () => void)?.()
                  })
                },
              }),
            }
            return tx
          },
        },
      } as Record<string, unknown>
      queueMicrotask(() => {
        if (fault === 'error') (request.onerror as () => void)?.()
        else if (fault === 'blocked') (request.onblocked as () => void)?.()
        else {
          ;(request.onupgradeneeded as () => void)?.()
          ;(request.onsuccess as () => void)?.()
        }
      })
      return request
    },
  } as unknown as IDBFactory
}

describe('a database that goes wrong', () => {
  for (const fault of ['throws', 'error', 'blocked', 'transaction', 'get']) {
    it(`is called unavailable when it ${fault}`, async () => {
      const report = await checkLaunch({
        storage: fakeStorage(),
        indexedDB: brokenFactory(fault),
        now: () => new Date(),
        persisted: async () => null,
        controlled: () => false,
        cacheCount: async () => null,
      })
      expect(report.indexedDb).to.equal('unavailable')
      expect(report.localStorage).to.equal('new')
    })
  }

  for (const fault of ['write', 'abort']) {
    it(`does not stop the launch when a marker cannot be written (${fault})`, async () => {
      // (a read that finds nothing, then a write that fails)
      const report = await checkLaunch({
        storage: fakeStorage(),
        indexedDB: brokenFactory(fault),
        now: () => new Date(),
        persisted: async () => null,
        controlled: () => false,
        cacheCount: async () => null,
      })
      expect(report.indexedDb).to.equal('new')
    })
  }
})

describe('the launch of this page', () => {
  const exporter = new InMemorySpanExporter()
  beforeEach(async () => {
    localStorage.clear()
    await deleteDatabase('chordless-launch')
    setTelemetryPreference(true)
    trace.disable()
    trace.setGlobalTracerProvider(
      new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] })
    )
    exporter.reset()
  })
  const realFetch = window.fetch
  /** The Worker's answer to `POST /session/cookie` (a number is a status, `'down'` is no connection) */
  const cookieAnswers = (answer: number | 'down') => {
    window.fetch = async (input, init) => {
      if (String(input).endsWith('/session/cookie')) {
        if (answer === 'down') throw new TypeError('offline')
        return new Response('{}', { status: answer })
      }
      return realFetch(input, init)
    }
  }
  afterEach(async () => {
    window.fetch = realFetch
    trace.disable()
    localStorage.clear()
    await deleteDatabase('chordless-launch')
  })

  it("reads the Worker's answer about the cookie as yes, no, or not known", async () => {
    cookieAnswers(200)
    expect(await sessionCookieValid()).to.equal(true)
    cookieAnswers(401)
    expect(await sessionCookieValid()).to.equal(false)
    cookieAnswers(500)
    expect(await sessionCookieValid()).to.equal(null)
    cookieAnswers('down')
    expect(await sessionCookieValid()).to.equal(null)
    // (offline, it is not asked at all)
    let asked = false
    window.fetch = async () => {
      asked = true
      return new Response('{}', { status: 200 })
    }
    expect(await sessionCookieValid(false)).to.equal(null)
    expect(asked).to.equal(false)
  })

  it('reports a lost sign-in with a kept cookie as evicted', async () => {
    cookieAnswers(200)
    await reportLaunch()
    const [span] = exporter
      .getFinishedSpans()
      .filter(finished => finished.name === 'chordless.storage.launch')
    expect(span.attributes['chordless.storage.signed_in_record']).to.equal(false)
    expect(span.attributes['chordless.storage.cookie_valid']).to.equal(true)
    expect(span.attributes['chordless.storage.evicted']).to.equal(true)
  })

  it('does not ask about the cookie when every store kept its marker', async () => {
    let asked = false
    window.fetch = async () => {
      asked = true
      return new Response('{}', { status: 200 })
    }
    await reportLaunch(async () => ({
      localStorage: 'kept',
      indexedDb: 'kept',
      launches: 5,
      firstSeen: '2026-10-30T10:00:00.000Z',
      previous: '2026-11-01T09:00:00.000Z',
      persisted: true,
      controlled: true,
      caches: 1,
    }))
    const [span] = exporter
      .getFinishedSpans()
      .filter(finished => finished.name === 'chordless.storage.launch')
    expect(asked).to.equal(false)
    expect(span.attributes).to.not.have.property('chordless.storage.cookie_valid')
    expect(span.attributes['chordless.storage.evicted']).to.equal(false)
  })

  it('is checked once however many ask, and reported as a span', async () => {
    cookieAnswers(401)
    const first = launchReport()
    expect(launchReport()).to.equal(first)
    const report = await first
    expect(report.launches).to.be.at.least(1)
    await reportLaunch()
    const [span] = exporter
      .getFinishedSpans()
      .filter(finished => finished.name === 'chordless.storage.launch')
    expect(span.attributes['chordless.storage.launches']).to.equal(report.launches)
    expect(span.attributes).to.have.property('chordless.storage.signed_in_record')
  })
})
