/**
 * The first sign-in on a device that has nothing yet: the person's songs and setlists are fetched before the app
 * opens, so it never shows an empty library that fills in behind them. A device that already holds songs or setlists
 * syncs in the background as before; a failure (offline, the Worker) is only logged, and the background sync tries again.
 */
export interface InitialSyncDeps {
  online(): boolean
  /** The default space's id, and whether it holds any songs or setlists */
  space(): Promise<{ id: string; empty: boolean }>
  sync(spaceId: string): Promise<void>
}

export async function initialSyncIfNewDevice(deps: InitialSyncDeps = realDeps): Promise<void> {
  if (!deps.online()) return
  try {
    const space = await deps.space()
    if (space.empty) await deps.sync(space.id)
  } catch (error) {
    console.warn('[Auth] The first sync on this device failed; it will be retried:', error)
  }
}

/* v8 ignore start -- wiring to the real local IndexedDB database and sync: the rule above is what the tests hold */
const realDeps: InitialSyncDeps = {
  online: () => navigator.onLine,
  space: async () => {
    const db = await (await import('../spaces/all-spaces.ts')).openDefaultSpace()
    const [songs, setlists] = await Promise.all([db.getAllSongs(), db.getAllSetlists()])
    return { id: db.spaceId, empty: songs.length + setlists.length === 0 }
  },
  sync: async id =>
    (await import('./space-data-runtime.ts')).syncSpaceDataFor(id, { all: true, trigger: 'other' }),
}
/* v8 ignore stop */
