/** Current-space wiring; account-wide polling and sockets remain step 5 of the D1 plan. */

import { getStoredBlob } from '../account/google-auth.ts'
import type { WorkerConnection } from '../account/worker-call.ts'
import { workerConnection } from '../account/worker-connection.ts'
import { goTo } from '../app/navigation.ts'
import { DataChangeEvent } from '../data-changes.ts'
import type { Space } from '../data-types.ts'
import { type ChordlessDB, openSpace } from '../db.ts'
import { handleLostLibrary, isLibraryLost } from '../spaces/lost-library.ts'
import { personFor } from '../spaces/people.ts'
import { getSpaceById, listSpaces, updateSpace } from '../spaces/space.ts'
import { spaceTitle } from '../spaces/space-label.ts'
import { moveToServer, serverSteps } from '../spaces/space-move.ts'
import { TeamSpacesAddedEvent } from '../spaces/team-memberships.ts'
import type { SyncTrigger } from '../telemetry/sync-trace.ts'
import { phase, recordSpan, reportError, tally, traced } from '../telemetry/telemetry.ts'
import { t } from '../text.ts'
import { toast } from '../toast.ts'
import { errorMessage, UserError } from '../utils/errors.ts'
import { isTimeout } from '../utils/fetch-in-time.ts'
import { apiCompatibility } from './api-compatibility.ts'
import {
  type Delivery,
  deliveryFor,
  libraryName,
  requestDelivery,
  requestRefresh,
} from './background-setlists.ts'
import { recordSync } from './last-sync.ts'
import {
  LibrarySongSyncConflict,
  songsChangedHere,
  syncLibrarySongs,
  syncPersonalLibrarySongs,
  syncSongsThen,
} from './library-song-sync.ts'
import { PartlySynced } from './partly-synced.ts'
import { waitingClashes } from './song-clash-page.ts'
import { ClashTelling, clashToast } from './song-clash-telling.ts'
import { type ReportSongs, trackSongSync } from './song-sync-progress.ts'
import {
  type LeaderNames,
  personalDataTransport,
  SpaceDataSync,
  spaceDataTransport,
  type Written,
} from './space-data.ts'
import { SpaceDataStore, SpaceOutboxChangedEvent } from './space-data-store.ts'
import { PERSONAL, UnsentEdits, whatSyncs } from './space-sync-rules.ts'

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
const unsent = new UnsentEdits()

/** Whether edits made here are waiting to be sent */
export function hasUnsentChanges(): boolean {
  return unsent.any
}

/**
 * What started a sync, as the sync's span says (docs/OBSERVABILITY.md): `manual` (a button), `tick` (the
 * minute timer), `resume` (the app opened or came back), `online`, `edit` (a change made here), `live`
 * (another device said it changed something), or `other`
 */
export type { SyncTrigger } from '../telemetry/sync-trace.ts'

export class SpaceDataAutoSync {
  readonly #deps: {
    win: EventTarget
    doc: EventTarget
    /** The spaces to sync on a timer, and on coming back: all of the device's (a team that is not followed is not) */
    spaces: () => Promise<string[]>
    visible: () => boolean
    run: (spaceId: string, trigger: SyncTrigger) => void
    every: (fn: () => void) => () => void
  }
  #cancel: (() => void) | null = null
  constructor(deps: {
    win: EventTarget
    doc: EventTarget
    spaces: () => Promise<string[]>
    visible: () => boolean
    run: (spaceId: string, trigger: SyncTrigger) => void
    every: (fn: () => void) => () => void
  }) {
    this.#deps = deps
  }
  #send = (trigger: SyncTrigger) => {
    void this.#deps
      .spaces()
      .then(ids => {
        for (const id of ids) this.#deps.run(id, trigger)
      })
      .catch(error => console.warn('[Sync] Could not list the spaces to sync:', error))
  }
  #resume = () => {
    if (this.#deps.visible()) this.#send('resume')
  }
  #tick = () => {
    if (this.#deps.visible()) this.#send('tick')
  }
  #online = () => this.#send('online')
  #teamsAdded = () => this.#send('other')
  #queued = (event: Event) => {
    const { spaceId, teamId } = event as SpaceOutboxChangedEvent
    const queued = (id: string) => {
      unsent.queued(id)
      this.#deps.run(id, 'edit')
    }
    if (!teamId) queued(spaceId)
    else
      void listSpaces()
        .then(spaces => {
          const owner = spaces.find(space => space.team?.id === teamId)
          if (owner) queued(owner.id)
        })
        /* v8 ignore next -- this lookup can fail when the browser's local storage is unavailable */
        .catch(error => console.warn('[Sync] Could not find the team with an edit:', error))
  }

  #edited = (event: Event) => {
    const { change } = event as DataChangeEvent
    // (what the next sync of a library's songs has to compare: library-song-sync.ts)
    if (
      (change.origin === 'local' || change.remote) &&
      ['song', 'chart', 'score'].includes(change.kind)
    )
      songsChangedHere(change)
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
    win.addEventListener(TeamSpacesAddedEvent.type, this.#teamsAdded)
    doc.addEventListener('visibilitychange', this.#resume)
    this.#cancel = this.#deps.every(this.#tick)
    this.#send('resume')
  }
  stop(): void {
    const { win, doc } = this.#deps
    win.removeEventListener(DataChangeEvent.type, this.#edited)
    win.removeEventListener(SpaceOutboxChangedEvent.type, this.#queued)
    win.removeEventListener('online', this.#online)
    win.removeEventListener(TeamSpacesAddedEvent.type, this.#teamsAdded)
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

/** A request that did not get to the server, in the browser's wording (Chrome, Safari, Firefox), or was given up after too long */
export function isNetworkFailure(error: unknown): boolean {
  return (
    isTimeout(error) ||
    (error instanceof TypeError &&
      /failed to fetch|load failed|networkerror|network request/i.test(error.message))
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
const failures = new BackgroundSyncFailures()
/** Which songs changed in two places the person has been told of, for each space: once for each new set (docs/SONG_CLASH.md) */
const clashTelling = new ClashTelling()

/** Songs that wait for a choice are told of once, with the way to choose; not as a failure of the sync, which they are not */
async function tellClashes(spaceId: string): Promise<void> {
  const waiting = await waitingClashes(spaceId)
  if (!clashTelling.isNews(spaceId, waiting)) return
  const [message, options] = clashToast(waiting, url => void goTo(url))
  toast(message, options)
}

/** Manual syncs may name any space. Automatic ticks go to every space (startSpaceDataSync). */
export async function syncSpaceDataFor(
  spaceId: string,
  options: {
    all?: boolean
    /** Refused edits to send again, by their ids in the outbox */
    retryRefused?: readonly string[]
    /** What started it, for the sync's span (default `other`) */
    trigger?: SyncTrigger
    /** Told how many songs have been sent, as a move sends them */
    progress?: (sent: number, total: number) => void
  } = {}
): Promise<void> {
  if (!(await apiCompatibility.canSync())) throw new UserError(t('api-update-required'))
  if (!navigator.onLine) return
  const space = await getSpaceById(spaceId)
  // A Personal space still on this device alone or still linked to Drive moves to Chordless first, if it is to (switch-to-chordless.ts):
  // then it syncs here like any moved one (the move syncs it, all of it)
  /* v8 ignore next 4 -- wiring to the real account and Worker: the rule is tested in switch-to-chordless.test.ts */
  if (space && !space.team && !space.server) {
    const { switchCurrentSpaceIfMoved } = await import('./switch-to-chordless.ts')
    if (await switchCurrentSpaceIfMoved(space)) return
  }
  const syncs = space && whatSyncs(space)
  if (!syncs) return
  const signIn = await getStoredBlob()
  if (!signIn) return
  let account = ''
  const remember = (id: string) => {
    account = id
  }
  const connection = workerConnection()
  const { teamId } = syncs
  const personal = syncs.as === 'personal'
  const church = syncs.as === 'church'
  const db = await openSpace(spaceId, 'sync')
  let scheduledFor = ''
  const onAccount = (id: string) => {
    if (!id) return
    scheduledFor = id
    allowBackground(space, db, id, signIn.updated_at, 'refresh')
  }
  const latestAtStart = unsent.latest(spaceId)
  /**
   * What could not be synced: songs changed in two places, which wait for a choice, or what a newer app wrote. All else of the space is synced
   * meanwhile. Thrown at the end, to be told
   */
  let left: PartlySynced | undefined
  /** What this sync was refused: what its toast is about, and so all that its Try again sends again */
  const refused: string[] = []
  try {
    const store = new SpaceDataStore(db, syncs.kinds)
    const sync = new SpaceDataSync({
      store,
      // (a church's administration is the server's: what is sent is only what it takes, led by a worship leader or a name)
      beforeSend: church ? async () => store.tidyForChurch(await churchLeaders(db)) : undefined,
      online: () => navigator.onLine,
      transport: personal
        ? personalDataTransport(connection, leadersOf(db), remember)
        : spaceDataTransport(teamId, connection, remember),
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
      refused: (reason, id) => {
        refused.push(id)
        toast(t('space-data-refused'), {
          kind: 'error',
          details: reason,
          action: {
            label: t('action-try-again'),
            run: () => syncSpaceDataFor(spaceId, { trigger: 'manual', retryRefused: refused }),
          },
        })
      },
    })
    await inSyncSpan(
      {
        'chordless.sync.trigger': options.trigger ?? 'other',
        'chordless.sync.operation': options.all ? 'Sync' : 'Incremental sync',
        'chordless.sync.space_kind': syncs.as,
      },
      async () => {
        // (a song changed in two places waits for a choice: it does not hold up the space's setlists, docs/SONG_CLASH.md)
        const songs = (run: (report: ReportSongs) => Promise<void>) =>
          phase('chordless.sync.songs', {}, () => trackSongSync(spaceId, spaceTitle(space), run))
        await syncSongsThen(
          async () => {
            if (space.server) {
              await songs(report =>
                syncPersonalLibrarySongs(space.server?.libraryId as string, db, connection, {
                  report,
                  onAccount,
                  authUpdatedAt: signIn.updated_at,
                  progress: options.progress,
                })
              )
            } else if (church) {
              await songs(report =>
                syncLibrarySongs(teamId, db, connection, {
                  report,
                  onAccount,
                  authUpdatedAt: signIn.updated_at,
                })
              )
            }
          },
          () => sync.sync(options)
        )
      }
    ).catch(error => {
      if (!(error instanceof PartlySynced)) throw error
      left = error
    })
    allowBackground(
      space,
      db,
      account,
      signIn.updated_at,
      scheduledFor === account ? 'upload' : 'both'
    )
    unsent.synced(spaceId, latestAtStart, (await store.pending()).length > 0)
  } catch (error) {
    // The Personal space was moved as another account, and this device is signed in as this one (lost-library.ts)
    if (!(space.server && isLibraryLost(error))) throw error
    const { lostLibraryDeps } = await import('../spaces/lost-library-ui.ts')
    if (!(await handleLostLibrary(space, lostLibraryDeps)))
      throw new UserError(t('space-library-lost'))
    return syncSpaceDataFor(spaceId, options)
  } finally {
    db.db?.close()
  }
  const isClash = left instanceof LibrarySongSyncConflict
  // (what is told as a failure is told once, until there is none)
  if (!left || isClash) failures.succeeded(spaceId)
  if (!isClash) clashTelling.forget(spaceId)
  // (the account page says when a space last synced: the every-minute sync counts)
  recordSync(spaceId)
  // (a church team's setlists' overlays too: what the person keeps for them, their own annotations among it)
  if (personal || church)
    await syncOverlaysOf(spaceId, connection, personal ? undefined : 'setlists')
  if (left) throw left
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
async function syncOverlaysOf(
  spaceId: string,
  connection: WorkerConnection,
  only?: 'setlists'
): Promise<void> {
  try {
    const { syncOverlays } = await import('./overlay-sync.ts')
    const db = await openSpace(spaceId, 'sync')
    try {
      await syncOverlays({ db, connection, only })
    } finally {
      db.db?.close()
    }
  } catch (error) {
    console.warn('[Overlays] Could not sync what you keep for yourself:', errorMessage(error))
    reportError(error, { 'chordless.error.where': 'overlays.sync' })
  }
}

/**
 * Move a Personal space to the server, once and for good (space-move.ts): its songs and setlists are sent, and nothing is
 * synced from Drive again. A space that is not a Personal one does not move.
 */
export async function moveSpaceToServerNow(
  spaceId: string,
  combine = false,
  progress?: (sent: number, total: number) => void
): Promise<void> {
  const space = await getSpaceById(spaceId)
  if (!space || space.team || space.server)
    throw new Error('Only a Personal space that is not on Chordless yet can move')
  const server = serverSteps(workerConnection())
  await moveToServer(
    {
      ...server,
      seed: async () => {
        const db = await openSpace(spaceId, 'sync')
        try {
          await new SpaceDataStore(db, PERSONAL).seedPersonalMove()
        } finally {
          db.db?.close()
        }
      },
      mark: async (libraryId, movedAt) => {
        await updateSpace(spaceId, { server: { libraryId, movedAt } })
      },
      sync: () => syncSpaceDataFor(spaceId, { all: true, progress }),
      now: () => new Date().toISOString(),
    },
    combine
  )
}

/* v8 ignore start -- the browser's own background sync, which there is none of in a unit test: tests/background-upload.playwright.ts */
/** Confirmed by this page's last successful read. A cold offline launch leaves uploads to foreground sync. */
const confirmed = new Map<string, Delivery>()
const lastRefresh = new Map<string, string>()
function registered(delivery: Delivery, mode: 'upload' | 'refresh', outcome: string) {
  // A foreground tick checks the periodic registration every minute.
  if (mode === 'refresh') {
    if (lastRefresh.get(delivery.spaceId) === outcome) return
    lastRefresh.set(delivery.spaceId, outcome)
  }
  recordSpan('chordless.background.registration', {
    'chordless.background.mode': mode,
    'chordless.background.android': Number(/Android/i.test(navigator.userAgent)),
    'chordless.background.space_kind': delivery.teamId ? 'team' : 'personal',
    'chordless.background.outcome': outcome,
  })
}

/** A space was synced: the browser may refresh it, and send what is made in it, with the app closed (background-setlists.ts) */
function allowBackground(
  space: Space,
  db: ChordlessDB,
  account: string,
  signedInAt: string,
  mode: 'refresh' | 'upload' | 'both'
): void {
  const delivery = deliveryFor(space, account, signedInAt, 'refresh')
  if (
    !delivery ||
    db.dbName !== libraryName(delivery) ||
    db.teamId !== (delivery.teamId ?? undefined)
  ) {
    confirmed.delete(space.id)
    return
  }
  if (mode !== 'upload')
    void requestRefresh(
      delivery,
      () => navigator.serviceWorker.getRegistration(),
      async () =>
        (
          await navigator.permissions.query({
            name: 'periodic-background-sync' as PermissionName,
          })
        ).state
    ).then(result => registered(delivery, 'refresh', result))
  if (mode === 'refresh') return
  if (deliveryFor(space, account, signedInAt)) confirmed.set(space.id, delivery)
  else confirmed.delete(space.id)
}

function scheduleUpload(id: string) {
  const delivery = confirmed.get(id)
  if (delivery && !apiCompatibility.retired)
    void requestDelivery(delivery, () => navigator.serviceWorker.getRegistration()).then(result =>
      registered(delivery, 'upload', result)
    )
}
/* v8 ignore stop */

/** The syncs that were started by themselves and are not over: nobody waits for them, but for a test, whose space would be gone from under one */
const underway = new Set<Promise<void>>()

/** Wait for the syncs that were started by themselves, and what is said of them */
export async function backgroundSyncsDone(): Promise<void> {
  while (underway.size) await Promise.all(underway)
}

/** Network failures retain the outbox; ticks, reconnect, and an explicit retry can send it later. */
function send(spaceId: string | undefined, trigger: SyncTrigger): void {
  if (!spaceId || apiCompatibility.retired) return
  const sync = syncSpaceDataFor(spaceId, { trigger }).catch(async error => {
    if (apiCompatibility.retired) return
    if (error instanceof LibrarySongSyncConflict) return tellClashes(spaceId)
    if (isNetworkFailure(error) && unsent.has(spaceId)) scheduleUpload(spaceId)
    const reason = failures.failed(spaceId, error)
    if (reason === null) return
    toast(t('space-data-refused'), {
      kind: 'error',
      details: reason,
      action: {
        label: t('action-try-again'),
        // (the sync failed, and nothing was refused by it: what was refused before is not sent again)
        run: () => syncSpaceDataFor(spaceId, { trigger: 'manual' }),
      },
    })
  })
  underway.add(sync)
  void sync.finally(() => underway.delete(sync))
}

export function startSpaceDataSync(): () => void {
  const auto = new SpaceDataAutoSync({
    win: window,
    doc: document,
    visible: () => document.visibilityState === 'visible',
    run: (id, trigger) => {
      send(id, trigger)
      if (trigger === 'edit' && unsent.has(id) && (!navigator.onLine || document.hidden))
        scheduleUpload(id)
    },
    spaces: async () =>
      (await listSpaces())
        .filter(space => !space.team?.churchId || space.team.followed)
        .map(space => space.id),
    every: fn => {
      const timer = setInterval(fn, 60_000)
      return () => clearInterval(timer)
    },
  })
  const leaving = () => {
    if (document.visibilityState === 'hidden') for (const id of unsent.spaces()) scheduleUpload(id)
  }
  document.addEventListener('visibilitychange', leaving)
  auto.start()
  return () => {
    document.removeEventListener('visibilitychange', leaving)
    auto.stop()
    confirmed.clear()
  }
}
