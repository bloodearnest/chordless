/* v8 ignore start -- wiring to the real database and the page: the rule is tested in lost-library.ts, the dialogue in lost-library.test.ts */
/** What is said, and done, about a Personal space whose library is another account's (lost-library.ts) */
import '../components/app-modal.ts'
import type { AppModal } from '../components/app-modal.ts'
import type { Space } from './data-types.ts'
import { openSpace } from './db.ts'
import { forgetSync } from './last-sync.ts'
import type { LostChoice, LostDeps } from './lost-library.ts'
import { updateSpace } from './space.ts'
import { SpaceDataStore } from './space-data-store.ts'
import { t } from './text.ts'

/** The dialogue: which to do. Esc, or the other button, leaves it for now */
export function askLostLibrary(space: Pick<Space, 'name'>): Promise<LostChoice> {
  return new Promise(resolve => {
    const modal = document.createElement('app-modal') as AppModal
    modal.heading = t('space-library-lost-heading')
    modal.size = 'small'
    // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
    const message = document.createElement('p')
    message.textContent = t('space-library-lost-message', { name: space.name })
    modal.append(message)
    const choose = (choice: LostChoice) => () => {
      modal.remove()
      resolve(choice)
    }
    for (const [choice, id, label, primary] of [
      ['empty', 'lost-library-empty', t('space-library-lost-empty'), true],
      ['later', 'lost-library-later', t('space-library-lost-later'), false],
    ] as const) {
      // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
      const button = document.createElement('button')
      button.className = primary ? 'btn danger' : 'btn'
      button.id = id
      button.slot = 'actions'
      button.textContent = label
      button.addEventListener('click', choose(choice))
      modal.append(button)
    }
    modal.addEventListener('app-modal:close', choose('later'))
    document.body.append(modal)
    modal.open = true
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
