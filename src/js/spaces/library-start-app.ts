/* v8 ignore start -- start-up wiring to the real account, Worker and databases: the rule is tested in library-start.ts */
/**
 * Starts the app on libraries, if this device is set to (`librariesOn`): the move, and the first check against the server. A
 * failure is told and the app opens as it would: nothing here is needed to show a setlist.
 */
import { isAuthenticated } from '../account/google-auth.ts'
import { recordSpan, reportError } from '../telemetry/telemetry.ts'
import { LibraryRegistry } from './libraries-db.ts'
import { forgetLibraries, librariesOn, releaseLibraries } from './library-scope.ts'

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
      import('../toast.ts'),
      import('../text.ts'),
    ])
    await startLibraries({
      spaces: listSpaces,
      registry,
      move: moveToLibraries,
      forget: () => {
        forgetLibraries()
        releaseLibraries()
      },
      canSync: async () => navigator.onLine && (await isAuthenticated()),
      syncSpace: async id => {
        const { syncSpaceDataFor } = await import('../sync/space-data-runtime.ts')
        await syncSpaceDataFor(id, { all: true })
      },
      screen: libraryScreen(),
      say: which => toast(t(which === 'later' ? 'library-sync-later' : 'library-sync-failed')),
      report: summary =>
        recordSpan('chordless.libraries.start', {
          'chordless.libraries.outcome': summary.outcome,
          'chordless.libraries.moved': summary.moved,
          'chordless.libraries.already': summary.already,
          'chordless.libraries.left': summary.left,
          'chordless.libraries.dropped_edits': summary.droppedEdits,
          'chordless.libraries.duplicate_songs': summary.duplicateSongs,
          'chordless.libraries.waiting': summary.waiting,
          'chordless.libraries.checked': summary.checked,
          'chordless.libraries.failed': summary.failed,
          'chordless.libraries.ms': summary.ms,
        }),
      lock: work =>
        navigator.locks ? navigator.locks.request('chordless-libraries-start', work) : work(),
    })
  } catch (error) {
    console.warn('[Libraries] Could not start on libraries:', error)
    reportError(error, { 'chordless.libraries.start': 'error' })
  } finally {
    // (whatever happened, the app goes on: a space must not wait for a move that is not coming)
    releaseLibraries()
  }
}
/* v8 ignore stop */
