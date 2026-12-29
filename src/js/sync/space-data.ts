/** The device's D1 sync: read space data responses, then send durable record edits without a debounce. */

import { answerOf } from '../account/api-answer.ts'
import { requestApi } from '../account/call-api.ts'
import { callWorker, TeamError, type WorkerConnection } from '../account/worker-call.ts'
import { phase, recordSpan, tally } from '../telemetry/telemetry.ts'
import { t } from '../text.ts'
import { PartlySynced } from './partly-synced.ts'
import type { SpaceDataStore } from './space-data-store.ts'
import type { SpaceData, SpaceOp, SpaceOpResult, SpaceSetlist } from './space-data-types.ts'
import { type PushNotifications, pushSpaceBatch } from './space-push.ts'

export type SpaceDataResponse =
  { moved: false } | { unchanged: true } | { data: SpaceData; etag: string | null }
export interface SpaceDataTransport {
  read(options: { all: boolean; etag: string | null }): Promise<SpaceDataResponse>
  write(ops: SpaceOp[]): Promise<SpaceOpResult[]>
}

export function spaceDataTransport(
  spaceId: string,
  connection: WorkerConnection,
  churchTeam = false,
  onAccount?: (account: string) => void
): SpaceDataTransport {
  const path = `/api/${churchTeam ? 'teams' : 'space'}/${encodeURIComponent(spaceId)}`
  return {
    async read({ all, etag }) {
      try {
        const response = await callWorker(
          {
            path: `${path}/data`,
            query: all ? { all: '1' } : undefined,
            headers: etag ? { 'If-None-Match': etag } : undefined,
            allowNotModified: true,
          },
          connection
        )
        onAccount?.(response.headers.get('X-Chordless-Account') ?? '')
        if (response.status === 304) return { unchanged: true }
        return {
          data: await answerOf('GET /api/teams/{teamId}/data', response),
          etag: response.headers.get('ETag'),
        }
      } catch (error) {
        if (error instanceof TeamError && error.status === 409 && error.message === 'not_moved')
          return { moved: false }
        throw error
      }
    },
    async write(ops) {
      const response = await callWorker(
        { method: 'POST', path: `${path}/batch`, body: { ops } },
        connection
      )
      const { results } = await answerOf('POST /api/teams/{teamId}/batch', response)
      if (!Array.isArray(results) || results.length !== ops.length)
        throw new Error('Invalid space write response')
      return results
    },
  }
}

/**
 * How a Personal space's leaders are told to the server, which has no people for it: a setlist there names its leader in
 * words (`leaderName`). The space keeps its people, and its setlists their `leaderId`s, as they always were.
 */
export interface LeaderNames {
  /** The names of the space's people, by id */
  names(): Promise<Map<string, string>>
  /** The id of the person with this name: one of the space's people, or made */
  idFor(name: string): Promise<string>
}

/** A setlist from the server as the space keeps it: a leader named in words is the person of that name */
async function fromServer(setlist: SpaceSetlist, leaders: LeaderNames): Promise<SpaceSetlist> {
  if (setlist.leaderId || !setlist.leaderName) return setlist
  return { ...setlist, leaderId: await leaders.idFor(setlist.leaderName), leaderName: null }
}

/** A setlist for the server: its leader, a person of the space, named in words */
function toServer(setlist: SpaceSetlist, names: Map<string, string>): SpaceSetlist {
  if (!setlist.leaderId) return setlist
  return { ...setlist, leaderId: null, leaderName: names.get(setlist.leaderId) ?? null }
}

/**
 * A Personal space's setlists on the server (`/api/account/setlists`, worker/src/personal-setlists.ts): read and
 * written as a Team's are, but only the setlists (its songs are the personal library's, and it has no people or pads
 * there), so the rest of the data is empty. Its leaders cross as names (LeaderNames).
 */
export function personalDataTransport(
  connection: WorkerConnection,
  leaders: LeaderNames,
  onAccount?: (account: string) => void
): SpaceDataTransport {
  return {
    async read({ etag }) {
      const response = await requestApi(
        'GET /api/account/setlists',
        {
          headers: etag ? { 'If-None-Match': etag } : undefined,
          allowNotModified: true,
        },
        connection
      )
      onAccount?.(response.headers.get('X-Chordless-Account') ?? '')
      if (response.status === 304) return { unchanged: true }
      const { setlists } = await answerOf('GET /api/account/setlists', response)
      return {
        data: {
          songs: [],
          setlists: await Promise.all(setlists.map(setlist => fromServer(setlist, leaders))),
          people: [],
          padSets: [],
          from: null,
        },
        etag: response.headers.get('ETag'),
      }
    },
    async write(ops) {
      const names = await leaders.names()
      const response = await callWorker(
        {
          method: 'POST',
          path: '/api/account/setlists/batch',
          body: {
            ops: ops.map(op =>
              op.kind === 'setlist' && op.op === 'put' && op.record
                ? { ...op, record: toServer(op.record as SpaceSetlist, names) }
                : op
            ),
          },
        },
        connection
      )
      const { results } = await answerOf('POST /api/account/setlists/batch', response)
      if (!Array.isArray(results) || results.length !== ops.length)
        throw new Error('Invalid space write response')
      return Promise.all(
        results.map(async result =>
          result.status === 'conflict' && result.current
            ? { ...result, current: await fromServer(result.current as SpaceSetlist, leaders) }
            : result
        )
      )
    },
  }
}

export type { Written } from './space-push.ts'

export class SpaceDataSync {
  #running: Promise<void> | null = null
  #again = false
  #all = false
  /** The refused edits to send again, by their ids in the outbox */
  #retry: string[] = []
  /** What the last read had that this version of the app cannot read, by id */
  #unread: string[] = []
  readonly #store: SpaceDataStore
  readonly #transport: SpaceDataTransport
  readonly #online: () => boolean
  readonly #notify: PushNotifications
  readonly #lock: <T>(work: () => Promise<T>) => Promise<T>
  readonly #beforeSend: (() => Promise<void>) | undefined

  constructor(
    options: PushNotifications & {
      store: SpaceDataStore
      transport: SpaceDataTransport
      online: () => boolean
      lock: <T>(work: () => Promise<T>) => Promise<T>
      /** Run before what is waiting is sent: a church team's makes it what the server takes (tidyForChurch) */
      beforeSend?: () => Promise<void>
    }
  ) {
    this.#store = options.store
    this.#transport = options.transport
    this.#online = options.online
    this.#lock = options.lock
    this.#beforeSend = options.beforeSend
    this.#notify = options
  }

  /** Calls made during an in-flight request get a trailing run, never a parallel sender. */
  sync({
    all = false,
    retryRefused = [],
  }: {
    all?: boolean
    retryRefused?: readonly string[]
  } = {}): Promise<void> {
    this.#all ||= all
    this.#retry.push(...retryRefused)
    this.#again = true
    if (this.#running) return this.#running
    this.#running = this.#lock(async () => {
      do {
        this.#again = false
        if (!this.#online()) return
        const all = this.#all
        this.#all = false
        const retry = this.#retry
        this.#retry = []
        await this.#sync(all, retry)
      } while (this.#again && this.#online())
    }).finally(() => {
      this.#running = null
    })
    return this.#running
  }

  async #sync(all: boolean, retry: string[]): Promise<void> {
    const state = await this.#store.state()
    if (!state.enabled) {
      await this.#store.probe()
      if (!(await this.#read(true))) return
    }
    if (retry.length) await this.#store.retryRefused(retry)
    await this.#beforeSend?.()
    // Bounded work, including conflicts and edits saved during a request; the next tick retries contention.
    await phase('chordless.sync.push', {}, async () => {
      for (let pass = 0; pass < 10 && this.#online(); pass++) {
        if (!(await pushSpaceBatch(this.#store, this.#transport, this.#notify))) break
      }
    })
    await phase('chordless.sync.pull', {}, () => this.#read(all))
    if (this.#unread.length) {
      recordSpan('chordless.sync.records_unread', {
        'chordless.sync.unread_count': this.#unread.length,
        'chordless.sync.unread': this.#unread.join('; '),
      })
      throw new PartlySynced(t('space-data-not-read', { count: this.#unread.length }))
    }
  }

  async #read(all: boolean): Promise<boolean> {
    const state = await this.#store.state()
    const result = await this.#transport.read({
      all: all || !state.complete,
      etag: all ? null : state.etag,
    })
    if ('moved' in result) {
      if (state.enabled) throw new Error('A D1 space may not revert to Drive')
      await this.#store.notMoved()
      return false
    }
    if ('data' in result) {
      this.#unread = (await this.#store.apply(result.data, result.etag)).unread
      tally('chordless.sync.setlist_rows', result.data.setlists.length)
    } else if (!state.enabled) throw new Error('First space data response was not returned')
    return true
  }
}
