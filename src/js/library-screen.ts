/** The blocking screen of a library's first check against the server (library-start.ts): what it is for, how far it has got, and Skip */
import '../components/app-modal.ts'
import '../components/progress-bar.ts'
import type { AppModal } from '../components/app-modal.ts'
import type { ProgressBar } from '../components/progress-bar.ts'
import { t } from './text.ts'

export function libraryScreen(): {
  show(): void
  progress(done: number, total: number): void
  hide(): void
  skipped: Promise<void>
} {
  let modal: AppModal | undefined
  let bar: ProgressBar | undefined
  let text: HTMLElement | undefined
  let skip!: () => void
  const skipped = new Promise<void>(resolve => {
    skip = resolve
  })
  return {
    skipped,
    show() {
      modal = document.createElement('app-modal') as AppModal
      modal.heading = t('library-sync-heading')
      modal.size = 'small'
      modal.hideCloseButton = true
      // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
      const message = document.createElement('p')
      message.textContent = t('library-sync-message')
      // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
      text = document.createElement('p')
      bar = document.createElement('progress-bar') as ProgressBar
      bar.label = t('library-sync-heading')
      // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
      const button = document.createElement('button')
      button.className = 'btn'
      button.id = 'library-sync-skip'
      button.slot = 'actions'
      button.textContent = t('library-sync-skip')
      button.addEventListener('click', () => skip())
      modal.append(message, text, bar, button)
      // (it cannot be dismissed but by Skip: Esc is Skip too)
      modal.addEventListener('app-modal:close', () => skip())
      document.body.append(modal)
      modal.open = true
    },
    progress(done, total) {
      if (bar) {
        bar.current = done
        bar.total = total
      }
      if (text)
        text.textContent = t('library-sync-progress', { done: Math.min(done + 1, total), total })
    },
    hide() {
      modal?.remove()
      modal = undefined
    },
  }
}
