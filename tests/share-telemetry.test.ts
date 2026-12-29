/**
 * Opening a share leaves one span saying how it went (src/js/share/share-receiver.ts, docs/OBSERVABILITY.md):
 * the outcome, where the setlist came from (the download, the worker's 304, the copy on the device)
 * and what it cost.
 */
import { expect } from '@open-wc/testing'
import { trace } from '@opentelemetry/api'
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace'
import { setTelemetryPreference } from '../src/js/settings/preferences.ts'
import { openShare, SHARED_DB_ID } from '../src/js/share/share-receiver.ts'
import { deleteDatabase, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const exporter = new InMemorySpanExporter()
const FILE = `sh_${'a'.repeat(22)}`

beforeEach(() => {
  localStorage.clear()
  setTelemetryPreference(true)
  trace.disable()
  trace.setGlobalTracerProvider(
    new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] })
  )
  exporter.reset()
})

afterEach(async () => {
  trace.disable()
  localStorage.clear()
  await deleteDatabase(SHARED_DB_ID)
})

const share = (expiresAt = '2099-01-01T23:59:59.999Z') => ({
  shareId: FILE,
  expiresAt,
  setlist: {
    setlistId: 'set-1',
    date: '2026-10-11',
    time: '10:30',
    type: 'Church Service',
    name: '',
    leader: 'Ann Smith',
    songs: [{ songUuid: 'u1', title: 'Alpha', key: 'A', tempo: null, notes: '', annotations: [] }],
  },
  songs: [
    {
      songUuid: 'u1',
      title: 'Alpha',
      bundle: { format: 1, chordpro: '{title: Alpha}\n{key: G}\n[G]Alpha line', musicxml: null },
    },
  ],
})

const served = (expiresAt?: string) =>
  (async (_url: string, init?: RequestInit) => {
    if (new Headers(init?.headers).get('If-None-Match') === '"e1"') {
      return new Response(null, { status: 304 })
    }
    return Response.json(share(expiresAt), { headers: { ETag: '"e1"' } })
  }) as unknown as typeof fetch

const offline = (async () => {
  throw new TypeError('Failed to fetch')
}) as unknown as typeof fetch

const status = (code: number) =>
  (async () => new Response(null, { status: code })) as unknown as typeof fetch

/** Open a share and give the one span it made */
async function opened(fetchFile: typeof fetch) {
  exporter.reset()
  const result = await openShare(FILE, { fetchFile })
  if (result.state === 'ready') result.db.db?.close()
  const spans = exporter.getFinishedSpans().filter(span => span.name === 'chordless.share.open')
  expect(spans).to.have.length(1)
  return spans[0].attributes
}

describe('the span of opening a share', () => {
  it('says a first open downloaded it, with its songs', async () => {
    const attributes = await opened(served())
    expect(attributes).to.include({
      'chordless.share.id': FILE,
      'chordless.share.kind': 'server',
      'chordless.share.outcome': 'ready',
      'chordless.share.via': 'downloaded',
      'chordless.share.had_copy': false,
      'chordless.share.songs': 1,
      'chordless.share.http_status': 200,
    })
    expect(attributes).to.have.property('chordless.share.open_ms')
  })

  it('says a later open found the worker’s copy unchanged', async () => {
    const fetchFile = served()
    await opened(fetchFile)
    expect(await opened(fetchFile)).to.include({
      'chordless.share.outcome': 'ready',
      'chordless.share.via': 'not_modified',
      'chordless.share.had_copy': true,
    })
  })

  it('says it was shown from the device when there was no answer', async () => {
    await opened(served())
    expect(await opened(offline)).to.include({
      'chordless.share.outcome': 'ready',
      'chordless.share.via': 'local_copy',
      'chordless.share.reason': 'offline',
    })
    expect(await opened(status(502))).to.include({
      'chordless.share.via': 'local_copy',
      'chordless.share.reason': 'server_error',
      'chordless.share.http_status': 502,
    })
  })

  it('says why a share could not be opened', async () => {
    expect(await opened(offline)).to.include({ 'chordless.share.outcome': 'unavailable' })
    expect(await opened(status(404))).to.include({
      'chordless.share.outcome': 'ended',
      'chordless.share.http_status': 404,
    })
  })

  it('says a link to a Drive file has ended', async () => {
    exporter.reset()
    await openShare('1gaujHBXmLfJDPtBn5plrCrTukHnkIB8Y', { fetchFile: served() })
    const [span] = exporter.getFinishedSpans().filter(({ name }) => name === 'chordless.share.open')
    expect(span.attributes).to.include({
      'chordless.share.kind': 'drive',
      'chordless.share.outcome': 'ended',
    })
  })

  it('says so when the open threw, and still throws', async () => {
    const broken = (async () => ({
      status: 200,
      ok: true,
      headers: {
        get: () => {
          throw new Error('boom')
        },
      },
    })) as unknown as typeof fetch
    exporter.reset()
    let thrown: unknown
    try {
      await openShare(FILE, { fetchFile: broken })
    } catch (error) {
      thrown = error
    }
    expect(thrown).to.be.instanceOf(Error)
    const [span] = exporter.getFinishedSpans().filter(({ name }) => name === 'chordless.share.open')
    expect(span.attributes['chordless.share.outcome']).to.equal('error')
  })
})
