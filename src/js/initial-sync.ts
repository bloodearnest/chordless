/**
 * The first sign-in on a device that has nothing yet: the person's songs and setlists are fetched before the app
 * opens, so it never shows an empty library that fills in behind them. A device that already holds songs or setlists
 * syncs in the background as before; a failure (offline, the Worker) is only logged, and the background sync tries again.
 */
import { openDefaultSpace } from './all-spaces.ts'

export async function initialSyncIfNewDevice(): Promise<void> {
  if (!navigator.onLine) return
  try {
    const db = await openDefaultSpace()
    const [songs, setlists] = await Promise.all([db.getAllSongs(), db.getAllSetlists()])
    if (songs.length > 0 || setlists.length > 0) return
    const { syncSpaceDataFor } = await import('./space-data-runtime.ts')
    await syncSpaceDataFor(db.spaceId, { all: true, trigger: 'other' })
  } catch (error) {
    console.warn('[Auth] The first sync on this device failed; it will be retried:', error)
  }
}
