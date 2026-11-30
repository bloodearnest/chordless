/* v8 ignore start -- start-up wiring to the real account, Worker and databases: the rule is tested in library-start.ts */
/**
 * Starts the app on libraries, if this device is set to (`librariesOn`): the move, and the first check against the server. A
 * failure is told and the app opens as it would: nothing here is needed to show a setlist.
 */
import { isAuthenticated } from './google-auth.ts'
import { LibraryRegistry } from './libraries-db.ts'
import { forgetLibraries, librariesOn } from './library-scope.ts'

export async function startLibrariesNow(): Promise<void> {
  if (!librariesOn()) return
  try {
    const registry = new LibraryRegistry()
    await registry.init()
    forgetLibraries(registry)
    const [
      { startLibraries },
      { moveToLibraries },
      { libraryScreen },
      { listSpaces },
      { toast },
      { t },
    ] = await Promise.all([
      import('./library-start.ts'),
      import('./library-move.ts'),
      import('./library-screen.ts'),
      import('./space.ts'),
      import('./toast.ts'),
      import('./text.ts'),
    ])
    await startLibraries({
      spaces: listSpaces,
      registry,
      move: moveToLibraries,
      forget: () => forgetLibraries(),
      canSync: async () => navigator.onLine && (await isAuthenticated()),
      syncSpace: async id => {
        const { syncSpaceDataFor } = await import('./space-data-runtime.ts')
        await syncSpaceDataFor(id, { all: true })
      },
      screen: libraryScreen(),
      say: which => toast(t(which === 'later' ? 'library-sync-later' : 'library-sync-failed')),
      lock: work =>
        navigator.locks ? navigator.locks.request('chordless-libraries-start', work) : work(),
    })
  } catch (error) {
    console.warn('[Libraries] Could not start on libraries:', error)
  }
}
/* v8 ignore stop */
