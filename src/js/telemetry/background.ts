/** A service worker has no localStorage. Only a page that can read the preference
 * can enable reporting. The runtime cache contains an empty response, never a report. */
const marker = '/__chordless_background_reports__'
const runtime = 'runtime-v1'

export async function mirrorReports(enabled: boolean) {
  try {
    await navigator.locks.request('chordless-background-reports', async () => {
      const cache = await caches.open(runtime)
      if (enabled) await cache.put(marker, new Response(null))
      else await cache.delete(marker)
    })
  } catch {
    // Cache storage can be unavailable.
  }
}

type Reason =
  | 'visible'
  | 'session_busy'
  | 'sign_in_changed'
  | 'space_changed'
  | 'library_missing'
  | 'initial_sync'
  | 'account'
  | 'http'
  | 'snapshot'
  | 'library_busy'
  | 'index'
  | 'charts'
  | 'dependency'
  | 'empty'
export class BackgroundStats {
  reason: Reason | undefined
  status = 0
  sent = 0
  accepted = 0
  conflicts = 0
  refused = 0
  setlists = 0
  candidates = 0
  charts = 0
  failed = false

  skip(reason: Reason) {
    this.reason = reason
  }
  outcome() {
    if (this.failed) return 'error'
    if (
      this.conflicts ||
      this.refused ||
      this.charts < this.candidates ||
      this.sent > this.accepted
    )
      return 'partial'
    if (this.reason) return this.setlists || this.charts || this.accepted ? 'partial' : 'skipped'
    return 'ok'
  }
}

type Mode = 'upload' | 'refresh'

// Same small OTLP/JSON envelope as boot.js. Only fixed labels and counters cross
// this boundary. Neither the delivery tag nor an exception is safe to export.
async function report(
  send: typeof fetch,
  traceId: string,
  start: number,
  wakeId: string,
  fields: Record<string, string | number>,
  stats?: BackgroundStats
) {
  try {
    if (!navigator.onLine) return
    const signal = AbortSignal.timeout(2000)
    const enabled = await navigator.locks.request(
      'chordless-background-reports',
      { signal },
      async () => Boolean(await caches.match(marker, { cacheName: runtime }))
    )
    if (!enabled) return
    const values = stats
      ? {
          ...fields,
          outcome: stats.outcome(),
          reason: stats.reason ?? 'none',
          status: stats.status,
          sent: stats.sent,
          accepted: stats.accepted,
          conflicts: stats.conflicts,
          refused: stats.refused,
          setlists: stats.setlists,
          charts: stats.charts,
          candidates: stats.candidates,
        }
      : fields
    const span = {
      name: stats ? 'chordless.background.run' : 'chordless.background.wake',
      traceId,
      spanId: stats ? crypto.randomUUID().replaceAll('-', '').slice(0, 16) : wakeId,
      parentSpanId: stats ? wakeId : undefined,
      kind: 1,
      startTimeUnixNano: `${start}000000`,
      endTimeUnixNano: `${stats ? Date.now() : start}000000`,
      status: { code: stats?.failed ? 2 : 0 },
      attributes: Object.entries(values).map(([key, value]) => ({
        key: `chordless.background.${key}`,
        value: typeof value === 'number' ? { intValue: value } : { stringValue: value },
      })),
    }
    await send('/api/otlp/v1/traces', {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resourceSpans: [
          {
            resource: {
              attributes: [{ key: 'service.name', value: { stringValue: 'chordless-web' } }],
            },
            scopeSpans: [{ scope: { name: 'chordless-background' }, spans: [span] }],
          },
        ],
      }),
    })
  } catch {
    // A dropped report must never retry or fail a sync.
  }
}

/** Start the wake report alongside the work. A killed worker may only send that first span. */
export async function observeBackground(
  mode: Mode,
  team: boolean,
  lastChance: boolean,
  work: (stats: BackgroundStats) => Promise<void>,
  send: typeof fetch = fetch
) {
  const stats = new BackgroundStats()
  const fields = {
    mode,
    android: Number(/Android/i.test(navigator.userAgent)),
    space_kind: team ? 'team' : 'personal',
    last_chance: Number(lastChance),
  }
  const traceId = crypto.randomUUID().replaceAll('-', '')
  const start = Date.now()
  const wakeId = crypto.randomUUID().replaceAll('-', '').slice(0, 16)
  const wake = report(send, traceId, start, wakeId, fields)
  try {
    await work(stats)
  } catch (error) {
    stats.failed = true
    throw error
  } finally {
    await Promise.all([
      wake,
      report(
        send,
        traceId,
        start,
        wakeId,
        { ...fields, retry_requested: Number(mode === 'upload' && stats.failed && !lastChance) },
        stats
      ),
    ])
  }
}
