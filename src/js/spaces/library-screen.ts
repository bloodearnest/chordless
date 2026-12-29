/** The blocking screen of a library's first check against the server (library-start.ts): its component, shown and told how far it has got */
import '../../components/library-sync-screen.ts'
import {
  type LibrarySyncScreen,
  LibrarySyncSkipEvent,
} from '../../components/library-sync-screen.ts'

export function libraryScreen(): {
  show(): void
  progress(done: number, total: number): void
  hide(): void
  skipped: Promise<void>
} {
  let screen: LibrarySyncScreen | undefined
  let skip!: () => void
  const skipped = new Promise<void>(resolve => {
    skip = resolve
  })
  return {
    skipped,
    show() {
      screen = document.createElement('library-sync-screen')
      screen.addEventListener(LibrarySyncSkipEvent.type, () => skip())
      document.body.append(screen)
    },
    progress(done, total) {
      if (screen) {
        screen.done = done
        screen.total = total
      }
    },
    hide() {
      screen?.remove()
      screen = undefined
    },
  }
}
