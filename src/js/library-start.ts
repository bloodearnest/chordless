/**
 * Starting the app on libraries (docs/DEVICE_LIBRARIES.md, "Moving each device"): make the libraries from the spaces if they
 * are not made, then check each one the move left waiting on a sync (`syncAfter`) against the server. Online, that is a
 * blocking screen with Skip; offline, or signed out, or failed, the app opens at once with a note, and the library stays
 * waiting, so the next start tries again. Nothing is ever lost by not waiting: the move copied everything.
 */
import type { Space } from './data-types.ts'
import type { LibraryRecord, LibraryRegistry } from './libraries-db.ts'
import type { MoveReport } from './library-move.ts'

/** What starting needs of the rest of the app (a test gives its own) */
export interface StartDeps {
  spaces(): Promise<Space[]>
  registry: LibraryRegistry
  move(spaces: Space[], registry: LibraryRegistry): Promise<MoveReport>
  /** The libraries are read again at the next open (the move made some) */
  forget(): void
  /** Whether there is a network and a sign-in: only then can the server be asked */
  canSync(): Promise<boolean>
  /** Check a library against the server: each of the spaces it was made from that has one */
  syncSpace(spaceId: string): Promise<void>
  /** The blocking screen: shown, told how far it has got, and hidden; `skipped` settles if the person chooses to go on */
  screen: {
    show(): void
    progress(done: number, total: number): void
    hide(): void
    skipped: Promise<void>
  }
  /** What the app says without stopping (a toast) */
  say(message: 'later' | 'failed'): void
  /**
   * Run `work` with no other window of the app doing the same: the move deletes a library it is rebuilding, so two windows
   * (an installed app and a browser tab) starting at once would break each other's. The one that waits finds it done.
   */
  lock<T>(work: () => Promise<T>): Promise<T>
  /** How the start went, for the app's anonymous reports: counts and an outcome, never what a library holds */
  report(summary: StartSummary): void
}

/** What starting on libraries did (docs/OBSERVABILITY.md, `chordless.libraries.start`) */
export interface StartSummary {
  /** `nothing`: no library waited; `later`: it could not ask the server (offline, signed out); `checked`: every library was; `skipped`: the person went on; `failed`: a check failed */
  outcome: 'nothing' | 'later' | 'checked' | 'skipped' | 'failed'
  /** Libraries made now, and already made */
  moved: number
  already: number
  /** Spaces left out of the move (a team never moved into its church, a second Personal space) */
  left: number
  /** Waiting edits dropped, and songs that more than one team held */
  droppedEdits: number
  duplicateSongs: number
  /** Libraries that waited on the server's word, were checked, and failed to be */
  waiting: number
  checked: number
  failed: number
  ms: number
}

/** Whether a library has anything on the server to be checked against: one of its spaces is a team's, or a Personal one that moved */
const hasServer = (library: LibraryRecord, spaces: Space[]) =>
  spaces.some(space => library.movedFrom.includes(space.id) && (space.team || space.server))

/**
 * @returns the libraries still waiting on a sync when the app goes on
 */
export function startLibraries(deps: StartDeps): Promise<string[]> {
  return deps.lock(() => start(deps))
}

async function start(deps: StartDeps): Promise<string[]> {
  const began = performance.now()
  const summary: StartSummary = {
    outcome: 'nothing',
    moved: 0,
    already: 0,
    left: 0,
    droppedEdits: 0,
    duplicateSongs: 0,
    waiting: 0,
    checked: 0,
    failed: 0,
    ms: 0,
  }
  const finish = (outcome: StartSummary['outcome'], left: string[]): string[] => {
    deps.report({ ...summary, outcome, ms: Math.round(performance.now() - began) })
    return left
  }
  const spaces = await deps.spaces()
  const moved = await deps.move(spaces, deps.registry)
  summary.moved = moved.moved.length
  summary.already = moved.already.length
  summary.left = moved.skipped.length
  summary.droppedEdits = moved.droppedEdits
  summary.duplicateSongs = moved.duplicateSongs
  deps.forget()
  const waiting: LibraryRecord[] = []
  for (const library of await deps.registry.listLibraries()) {
    if (library.syncAfter !== 'pending') continue
    // (a Personal space that was never signed in has nothing on the server to be checked against)
    if (hasServer(library, spaces)) waiting.push(library)
    else await deps.registry.syncDone(library.id)
  }
  summary.waiting = waiting.length
  if (waiting.length === 0) return finish('nothing', [])
  if (!(await deps.canSync())) {
    deps.say('later')
    return finish(
      'later',
      waiting.map(library => library.id)
    )
  }

  deps.screen.show()
  let skipped = false
  void deps.screen.skipped.then(() => {
    skipped = true
  })
  const failed: string[] = []
  const total = waiting.reduce((sum, library) => sum + library.movedFrom.length, 0)
  let done = 0
  try {
    for (const library of waiting) {
      let ok = true
      for (const spaceId of library.movedFrom) {
        deps.screen.progress(done, total)
        const space = spaces.find(each => each.id === spaceId)
        if (space && (space.team || space.server)) {
          // (a failure, or the person choosing to go on, ends the wait: the sync carries on or is tried again)
          const result = await Promise.race([
            deps.syncSpace(spaceId).then(
              () => 'ok' as const,
              () => 'failed' as const
            ),
            deps.screen.skipped.then(() => 'skipped' as const),
          ])
          if (result === 'failed') ok = false
          if (result === 'skipped') break
        }
        done++
      }
      if (skipped) break
      if (ok) {
        await deps.registry.syncDone(library.id)
        summary.checked++
      } else failed.push(library.id)
    }
  } finally {
    deps.screen.hide()
  }
  if (failed.length) deps.say('failed')
  summary.failed = failed.length
  const still = (await deps.registry.listLibraries()).filter(each => each.syncAfter === 'pending')
  return finish(
    failed.length ? 'failed' : skipped ? 'skipped' : 'checked',
    still.map(library => library.id)
  )
}
