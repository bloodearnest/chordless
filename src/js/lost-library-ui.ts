/* v8 ignore start -- wiring to the real database and the page: the rule is tested in lost-library.ts, the dialogue in lost-library.test.ts */
/** What is said, and done, about a Personal space whose library is another account's (lost-library.ts) */
import '../components/lost-library-dialog.ts'
import { LostLibraryChoiceEvent } from '../components/lost-library-dialog.ts'
import type { Space } from './data-types.ts'
import { openSpace } from './db.ts'
import { forgetSync } from './last-sync.ts'
import type { LostChoice, LostDeps } from './lost-library.ts'
import { updateSpace } from './space.ts'
import { SpaceDataStore } from './space-data-store.ts'

/** The dialogue: which to do. Esc, or the other button, leaves it for now */
export function askLostLibrary(space: Pick<Space, 'name'>): Promise<LostChoice> {
  return new Promise(resolve => {
    const dialog = document.createElement('lost-library-dialog')
    dialog.name = space.name
    dialog.addEventListener(
      LostLibraryChoiceEvent.type,
      event => {
        dialog.remove()
        resolve((event as LostLibraryChoiceEvent).choice)
      },
      { once: true }
    )
    document.body.append(dialog)
  })
}

/** The real things: the dialogue, and starting the space again */
export const lostLibraryDeps: LostDeps = {
  ask: askLostLibrary,
  async startEmpty(space) {
    const db = await openSpace(space.id, 'sync')
    try {
      await db.clearAll()
      // (what the first account's server last said is not the second's: the space starts with no word from any)
      await new SpaceDataStore(db, {
        readKinds: ['song', 'setlist', 'person', 'pad-set'],
        writeKinds: ['song', 'setlist', 'person', 'pad-set'],
      }).notMoved()
    } finally {
      db.db?.close()
    }
    await updateSpace(space.id, { server: undefined, rootRef: null, driveClientId: null })
    forgetSync(space.id)
  },
}
/* v8 ignore stop */
