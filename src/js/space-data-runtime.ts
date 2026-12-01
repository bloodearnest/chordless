/** Current-space wiring; account-wide polling and sockets remain step 5 of the D1 plan. */

import { DataChangeEvent } from './data-changes.ts'
import { type ChordlessDB, openSpace } from './db.ts'
import { getIdentityToken, isAuthenticated } from './google-auth.ts'
import {
  songsChangedHere,
  syncLibrarySongs,
  syncPersonalLibrarySongs,
} from './library-song-sync.ts'
import { handleLostLibrary, isLibraryLost } from './lost-library.ts'
import { personFor } from './people.ts'
import {
  getCurrentSpace,
  getSpaceById,
  listSpaces,
  SpaceChangeEvent,
  updateSpace,
} from './space.ts'
import {
  type LeaderNames,
  personalDataTransport,
  SpaceDataSync,
  spaceDataTransport,
  type Written,
} from './space-data.ts'
import { SpaceDataStore, SpaceOutboxChangedEvent } from './space-data-store.ts'
import type { SpaceRecordKind } from './space-data-types.ts'
import { moveToServer, serverSteps } from './space-move.ts'
import { phase, tally, traced } from './telemetry/telemetry.ts'
import { t } from './text.ts'
import { toast } from './toast.ts'
import { errorMessage, UserError } from './utils/errors.ts'
import type { WorkerConnection } from './worker-call.ts'

/**
 * A sync that sent changes made here has finished (sent on window): what the live channel waits
 * for before it tells the other devices (docs/LIVE_SYNC.md), so that they find the changes there
 */
export class SyncPushedEvent extends Event {
  static readonly type = 'sync:pushed'
  readonly teamId?: string
  /** What was sent: the setlists with their versions, and whether anything else (a song, a person) */
  readonly written: Written
  constructor(teamId?: string, written: Written = { setlists: [], other: true }) {
    super(SyncPushedEvent.type)
    this.teamId = teamId
    this.written = written
  }
}

declare global {
  interface WindowEventMap {
    [SyncPushedEvent.type]: SyncPushedEvent
  }
}

/** Spaces with edits that are queued and not yet sent, as far as this tab knows (for the session's reports) */
const unsent = new Set<string>()

/** Whether edits made here are waiting to be sent */
export function hasUnsentChanges(): boolean {
  return unsent.size > 0
}

/**
 * What started a sync, as the sync's span says (docs/OBSERVABILITY.md): `manual` (a button), `tick` (the
 * minute timer), `resume` (the app opened or came back), `online`, `edit` (a change made here), `live`
 * (another device said it changed something), or `other`
 */
export type SyncTrigger = 'manual' | 'tick' | 'resume' | 'online' | 'edit' | 'live' | 'other'

export class SpaceDataAutoSync {
  readonly #deps: {
    win: EventTarget
    doc: EventTarget
    current: () => string | null
    visible: () => boolean
    run: (spaceId: string, trigger: SyncTrigger) => void
    followed?: () => Promise<string[]>
    every: (fn: () => void) => () => void
  }
  #cancel: (() => void) | null = null
  constructor(deps: {
    win: EventTarget
    doc: EventTarget
    current: () => string | null
    visible: () => boolean
    run: (spaceId: string, trigger: SyncTrigger) => void
    followed?: () => Promise<string[]>
    every: (fn: () => void) => () => void
  }) {
    this.#deps = deps
  }
  #send = (trigger: SyncTrigger) => {
    const id = this.#deps.current()
    if (id) this.#deps.run(id, trigger)
    void this.#deps
      .followed?.()
      .then(ids => {
        for (const followed of ids) if (followed !== id) this.#deps.run(followed, trigger)
      })
      .catch(error => console.warn('[Team sync] Could not list followed teams:', error))
  }
  #resume = () => {
    if (this.#deps.visible()) this.#send('resume')
  }
  #tick = () => {
    if (this.#deps.visible()) this.#send('tick')
  }
  #online = () => this.#send('online')
  #spaceChanged = () => this.#send('other')
  #queued = (event: Event) => {
    const { spaceId } = event as SpaceOutboxChangedEvent
    unsent.add(spaceId)
    this.#deps.run(spaceId, 'edit')
  }
  #edited = (event: Event) => {
    const { change } = event as DataChangeEvent
    // (what the next sync of a library's songs has to compare: library-song-sync.ts)
    if (change.origin === 'local' && ['song', 'chart', 'score'].includes(change.kind))
      songsChangedHere()
    if (
      change.origin === 'local' &&
      ['setlist', 'person', 'song', 'chart', 'score', 'pad-set'].includes(change.kind)
    )
      this.#deps.run(change.spaceId, 'edit')
  }
  start(): void {
    const { win, doc } = this.#deps
    win.addEventListener(DataChangeEvent.type, this.#edited)
    win.addEventListener(SpaceOutboxChangedEvent.type, this.#queued)
    win.addEventListener('online', this.#online)
    win.addEventListener(SpaceChangeEvent.type, this.#spaceChanged)
    doc.addEventListener('visibilitychange', this.#resume)
    this.#cancel = this.#deps.every(this.#tick)
    this.#send('resume')
  }
  stop(): void {
    const { win, doc } = this.#deps
    win.removeEventListener(DataChangeEvent.type, this.#edited)
    win.removeEventListener(SpaceOutboxChangedEvent.type, this.#queued)
    win.removeEventListener('online', this.#online)
    win.removeEventListener(SpaceChangeEvent.type, this.#spaceChanged)
    doc.removeEventListener('visibilitychange', this.#resume)
    this.#cancel?.()
    this.#cancel = null
  }
}

/** How many automatic attempts in a row fail to reach the server before it is worth telling the person */
export const NETWORK_FAILURES_BEFORE_TOAST = 3
/**
 * ... over at least this long: a phone's page coming back from the background has no network for a moment, and
 * what that starts (the resume, an online event, an edit) can fail three times in as many seconds
 */
export const NETWORK_FAILURES_SPAN_MS = 2 * 60 * 1000

/** The browser's wording for a request that did not get to the server (Chrome, Safari, Firefox) */
export function isNetworkFailure(error: unknown): boolean {
  return (
    error instanceof TypeError &&
    /failed to fetch|load failed|networkerror|network request/i.test(error.message)
  )
}

/**
 * Which failures of the automatic sync are told to the person. The changes are on the device either
 * way, and the next tick, coming back online or opening the app tries again, so a request that did
 * not reach the server (a wifi that is waking, a page going to the background) is told only if it
 * keeps happening. Anything else is told at once, once for each reason until a sync works.
 */
export class BackgroundSyncFailures {
  #unreachable = new Map<string, { count: number; since: number }>()
  #told = new Map<string, string>()
  readonly #now: () => number

  constructor(now: () => number = Date.now) {
    this.#now = now
  }

  /** The reason to tell the person of, or null to say nothing now */
  failed(spaceId: string, error: unknown): string | null {
    if (isNetworkFailure(error)) {
      const now = this.#now()
      const streak = this.#unreachable.get(spaceId) ?? { count: 0, since: now }
      streak.count++
      this.#unreachable.set(spaceId, streak)
      if (
        streak.count < NETWORK_FAILURES_BEFORE_TOAST ||
        now - streak.since < NETWORK_FAILURES_SPAN_MS
      )
        return null
    }
    const reason = errorMessage(error)
    if (this.#told.get(spaceId) === reason) return null
    this.#told.set(spaceId, reason)
    return reason
  }

  succeeded(spaceId: string): void {
    this.#unreachable.delete(spaceId)
    this.#told.delete(spaceId)
  }
}

/* v8 ignore start -- wiring to the real account, database, Web Locks, window and clock; the lifecycle is tested above */
/** What a Personal space on the server holds there: its setlists (its songs are the library's) */
const PERSONAL: { readKinds: SpaceRecordKind[]; writeKinds: SpaceRecordKind[] } = {
  readKinds: ['setlist'],
  writeKinds: ['setlist'],
}
/** A church's worship leaders, by id: the people the server says may lead (a person made on a device never is one) */
async function churchLeaders(db: ChordlessDB): Promise<Set<string>> {
  return new Set(
    (await db.getAllPeople())
      .filter(person => person.leaderEligible === true && !person.deleted)
      .map(person => person.id)
  )
}

/** A Personal space's leaders, for the server, which names them: the space's people (people.ts) */
function leadersOf(db: ChordlessDB): LeaderNames {
  return {
    names: async () => new Map((await db.getAllPeople()).map(person => [person.id, person.name])),
    idFor: async name => {
      const made = personFor(await db.getAllPeople(), { name })
      if (!made) throw new Error('A leader needs a name')
      await db.savePeople(made.changed)
      return made.person.id
    },
  }
}
const controllers = new Map<string, Promise<SpaceDataSync>>()
const failures = new BackgroundSyncFailures()

/** Manual syncs may name any space. Automatic ticks still follow the current space until step 5. */
export async function syncSpaceDataFor(
  spaceId: string,
  options: {
    all?: boolean
    retryRefused?: boolean
    /** What started it, for the sync's span (default `other`) */
    trigger?: SyncTrigger
    /** Told how many songs have been sent, as a move sends them */
    progress?: (sent: number, total: number) => void
  } = {}
): Promise<void> {
  if (!navigator.onLine) return
  const space = await getSpaceById(spaceId)
  // A Personal space still on this device alone or on Drive moves to Chordless first, if it is to (switch-to-chordless.ts):
  // then it syncs here like any moved one (the move syncs it, all of it)
  /* v8 ignore next 4 -- wiring to the real account and Worker: the rule is tested in switch-to-chordless.test.ts */
  if (space && !space.team && !space.server) {
    const { switchCurrentSpaceIfMoved } = await import('./switch-to-chordless.ts')
    if (await switchCurrentSpaceIfMoved(space)) return
  }
  // A Team's, or a Personal space's that has moved to the server (space.server)
  if (!(space?.team || space?.server) || !(await isAuthenticated())) return
  const connection = {
    token: getIdentityToken,
    origin: location.origin,
    fetch: (input: RequestInfo | URL, init?: RequestInit) => window.fetch(input, init),
  }
  const personal = !space.team
  const teamId = space.team?.id ?? space.id
  // (a team that has become a church's is synced another way: a controller made for it before is not the one for it now)
  const mode = `${spaceId}:${space.team?.churchId ?? (space.server ? 'server' : '')}`
  let creating = controllers.get(mode)
  if (!creating) {
    creating = (async () => {
      const db = await openSpace(spaceId, 'sync')
      const church = Boolean(space.team?.churchId)
      const store = new SpaceDataStore(
        db,
        personal
          ? PERSONAL
          : church
            ? { readKinds: ['setlist', 'person'], writeKinds: ['setlist'] }
            : {}
      )
      return new SpaceDataSync({
        store,
        // (a church's administration is the server's: what is sent is only what it takes, led by a worship leader or a name)
        beforeSend: church ? async () => store.tidyForChurch(await churchLeaders(db)) : undefined,
        online: () => navigator.onLine,
        transport: personal
          ? personalDataTransport(connection, leadersOf(db))
          : spaceDataTransport(teamId, connection, Boolean(space.team?.churchId)),
        lock: work => {
          const asked = performance.now()
          return navigator.locks.request(`chordless-space-data-${spaceId}`, () => {
            // (another sync of this space, or another tab's, may have been ahead of this one)
            tally('chordless.sync.lock_wait_ms', Math.round(performance.now() - asked))
            return work()
          })
        },
        // (a Personal space has no live room: nothing tells other devices, which find it at their next sync)
        pushed: personal
          ? undefined
          : written => window.dispatchEvent(new SyncPushedEvent(teamId, written)),
        conflict: () => toast(t('space-data-conflict')),
        refused: reason =>
          toast(t('space-data-refused'), {
            kind: 'error',
            details: reason,
            action: {
              label: t('action-try-again'),
              run: () => syncSpaceDataFor(spaceId, { retryRefused: true }),
            },
          }),
      })
    })()
    controllers.set(mode, creating)
    void creating.catch(() => controllers.delete(mode))
  }
  const sync = await creating
  try {
    // (the songs go first: a setlist is refused for a song the library does not have; teams of a church that read one library
    // take turns, as two reading its songs at once would write them twice)
    const songsOf = async (read: (db: ChordlessDB) => Promise<unknown>) => {
      const db = await openSpace(spaceId, 'sync')
      const turn = `chordless-library-songs-${db.dbName}`
      await (navigator.locks ? navigator.locks.request(turn, () => read(db)) : read(db))
    }
    await inSyncSpan(
      {
        'chordless.sync.trigger': options.trigger ?? 'other',
        'chordless.sync.operation': options.all ? 'Sync' : 'Incremental sync',
        'chordless.sync.space_kind': personal
          ? 'personal'
          : space.team?.churchId
            ? 'church'
            : 'team',
      },
      async () => {
        if (space.server) {
          await phase('chordless.sync.songs', {}, () =>
            songsOf(db =>
              syncPersonalLibrarySongs(space.server?.libraryId as string, db, connection, {
                progress: options.progress,
              })
            )
          )
        } else if (space.team?.churchId) {
          await phase('chordless.sync.songs', {}, () =>
            songsOf(db => syncLibrarySongs(teamId, db, connection))
          )
        }
        await sync.sync(options)
      }
    )
  } catch (error) {
    // The Personal space was moved as another account, and this device is signed in as this one (lost-library.ts)
    if (!(space.server && isLibraryLost(error))) throw error
    const { lostLibraryDeps } = await import('./lost-library-ui.ts')
    if (!(await handleLostLibrary(space, lostLibraryDeps)))
      throw new UserError(t('space-library-lost'))
    controllers.delete(mode)
    return syncSpaceDataFor(spaceId, options)
  }
  failures.succeeded(spaceId)
  unsent.delete(spaceId)
  if (space.server) await syncOverlaysOf(spaceId, connection)
}

/** Whether a sync's span is open: the calls are counted on one at a time (telemetry.ts), so a second sync running meanwhile makes none */
let syncSpanOpen = false

/** Run a sync in a `chordless.sync.run` span, its calls counted on it, unless another sync's is open */
async function inSyncSpan<T>(
  attributes: Record<string, string>,
  work: () => Promise<T>
): Promise<T> {
  if (syncSpanOpen) return work()
  syncSpanOpen = true
  try {
    return await traced('chordless.sync.run', attributes, work, { trackCalls: true })
  } finally {
    syncSpanOpen = false
  }
}

/** What the person keeps for themselves goes with their space: a failure here is not one of the space's data */
async function syncOverlaysOf(spaceId: string, connection: WorkerConnection): Promise<void> {
  try {
    const { syncOverlays } = await import('./overlay-sync.ts')
    await syncOverlays({ db: await openSpace(spaceId, 'sync'), connection })
  } catch (error) {
    console.warn('[Overlays] Could not sync what you keep for yourself:', errorMessage(error))
  }
}

/**
 * Move a Personal space to the server, once and for good (space-move.ts): its songs and setlists are sent, and Drive is not
 * synced again. A space that is not a Personal one still on Drive does not move.
 */
export async function moveSpaceToServerNow(
  spaceId: string,
  combine = false,
  progress?: (sent: number, total: number) => void
): Promise<void> {
  const space = await getSpaceById(spaceId)
  if (!space || space.team || space.server)
    throw new Error('Only a Personal space on Drive can move')
  const server = serverSteps({
    token: getIdentityToken,
    origin: location.origin,
    fetch: (input, init) => window.fetch(input, init),
  })
  await moveToServer(
    {
      ...server,
      seed: async () =>
        new SpaceDataStore(await openSpace(spaceId, 'sync'), PERSONAL).seedPersonalMove(),
      mark: async (libraryId, movedAt) => {
        await updateSpace(spaceId, { server: { libraryId, movedAt } })
      },
      sync: () => syncSpaceDataFor(spaceId, { all: true, progress }),
      now: () => new Date().toISOString(),
    },
    combine
  )
}

export async function syncCurrentSpaceData(): Promise<void> {
  const { id } = getCurrentSpace()
  if (id) await syncSpaceDataFor(id)
}

/** Network failures retain the outbox; ticks, reconnect, and an explicit retry can send it later. */
function send(spaceId: string | undefined, trigger: SyncTrigger): void {
  if (!spaceId) return
  void syncSpaceDataFor(spaceId, { trigger }).catch(error => {
    const reason = failures.failed(spaceId, error)
    if (reason === null) return
    toast(t('space-data-refused'), {
      kind: 'error',
      details: reason,
      action: {
        label: t('action-try-again'),
        run: () => syncSpaceDataFor(spaceId, { retryRefused: true }),
      },
    })
  })
}

export function startSpaceDataSync(): () => void {
  const auto = new SpaceDataAutoSync({
    win: window,
    doc: document,
    current: () => getCurrentSpace().id,
    visible: () => document.visibilityState === 'visible',
    run: (id, trigger) => send(id, trigger),
    followed: async () =>
      (await listSpaces())
        .filter(space => space.team?.churchId && space.team.followed)
        .map(space => space.id),
    every: fn => {
      const timer = setInterval(fn, 60_000)
      return () => clearInterval(timer)
    },
  })
  auto.start()
  return () => auto.stop()
}
/* v8 ignore stop */
