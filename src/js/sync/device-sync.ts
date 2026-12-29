import type { StatusShown } from '../../components/status-view.ts'
import { getSignInState } from '../account/google-auth.ts'
import { openLibrary } from '../app/device-data.ts'
import type { SpaceOutboxRecord } from '../data-types.ts'
import { LibraryRegistry } from '../spaces/libraries-db.ts'
import { isOneOfMine, listSpaces } from '../spaces/space.ts'
import { t } from '../text.ts'
import { requestResult } from '../utils/idb.ts'
import { formatSyncTime, lastSyncOf } from './last-sync.ts'

/** Whether this device has what the others have, for the This device page. It only reads: nothing here syncs. */
export interface DeviceSync {
  signedIn: boolean
  /** The least recent of the last syncs of this person's spaces here (ISO time); null if any has never synced */
  synced: string | null
  /** Setlist changes made here and not sent. (An edited song is found by the sync itself, and is not counted.) */
  waiting: number
  /** Setlists changed here that the server did not accept, and that are not sent again by themselves */
  refused: number
}

/** Older than this, what is here may well be behind: an open app that is online syncs every minute */
const STALE_MS = 24 * 3_600_000

/** The setlist changes a library has waiting, from its outbox: not those the server refused, which do not go by themselves */
export function waitingIn(outbox: Pick<SpaceOutboxRecord, 'change' | 'refusal'>[]): number {
  return outbox.filter(entry => entry.change.kind === 'setlist' && !entry.refusal).length
}

/** Those the server did not accept: not a change that is not this person's to make for everyone, which stays here on purpose */
export function refusedIn(outbox: Pick<SpaceOutboxRecord, 'change' | 'refusal'>[]): number {
  return outbox.filter(
    ({ change, refusal }) => change.kind === 'setlist' && refusal && refusal.status !== 'forbidden'
  ).length
}

/** The setlist changes waiting, and refused, in every library on this device, from their local IndexedDB databases */
export async function waitingChanges(
  given?: LibraryRegistry
): Promise<Pick<DeviceSync, 'waiting' | 'refused'>> {
  const registry = given ?? new LibraryRegistry()
  await registry.init()
  try {
    const found = { waiting: 0, refused: 0 }
    for (const library of await registry.listLibraries()) {
      const db = await openLibrary(library)
      try {
        const outbox = (db.db as IDBDatabase)
          .transaction('space_outbox', 'readonly')
          .objectStore('space_outbox')
        const entries = (await requestResult(outbox.getAll())) as SpaceOutboxRecord[]
        found.waiting += waitingIn(entries)
        found.refused += refusedIn(entries)
      } finally {
        db.db?.close()
      }
    }
    return found
  } finally {
    // (a registry that was given is its giver's to close)
    if (!given) registry.db?.close()
  }
}

/** The least recent of these spaces' last syncs, or null if there are none or any has never synced */
export function leastRecentSync(times: (string | null)[]): string | null {
  return times.length > 0 && times.every(time => time !== null) ? [...times].sort()[0] : null
}

export async function deviceSync(): Promise<DeviceSync> {
  const [signIn, spaces, changes] = await Promise.all([
    getSignInState(),
    listSpaces(),
    waitingChanges(),
  ])
  return {
    signedIn: signIn !== 'signed-out',
    synced: leastRecentSync(spaces.filter(isOneOfMine).map(space => lastSyncOf(space.id))),
    ...changes,
  }
}

/** The Sync row: when this device last synced, or what stands in the way */
export function syncStatus(
  sync: DeviceSync | null,
  now = new Date()
): StatusShown & { state: string } {
  if (!sync)
    return {
      state: 'unknown',
      look: 'none',
      icon: 'ban',
      label: t('device-sync-unknown'),
      detail: t('device-sync-unknown-detail'),
    }
  if (!sync.signedIn)
    return {
      state: 'signed-out',
      look: 'none',
      icon: 'ban',
      label: t('device-sync-signed-out'),
      detail: t('device-sync-signed-out-detail'),
    }
  const when = sync.synced ? t('space-synced', { when: formatSyncTime(sync.synced, now) }) : ''
  // (before what waits: that goes by itself, and this does not)
  if (sync.refused > 0)
    return {
      state: 'refused',
      look: 'warn',
      icon: 'warning',
      label: t('device-sync-refused', { count: sync.refused }),
      detail: t('device-sync-refused-detail'),
    }
  if (sync.waiting > 0)
    return {
      state: 'waiting',
      look: 'warn',
      icon: 'clock',
      label: t('device-sync-waiting', { count: sync.waiting }),
      detail: [t('device-sync-waiting-detail'), when && `${when}.`].filter(Boolean).join(' '),
    }
  if (!sync.synced)
    return {
      state: 'never',
      look: 'warn',
      icon: 'clock',
      label: t('space-not-synced'),
      detail: t('device-sync-never-detail'),
    }
  if (now.getTime() - Date.parse(sync.synced) > STALE_MS)
    return {
      state: 'stale',
      look: 'warn',
      icon: 'clock',
      label: when,
      detail: t('device-sync-stale-detail'),
    }
  return {
    state: 'synced',
    look: 'good',
    icon: 'check',
    label: when,
    detail: t('device-sync-detail'),
  }
}
