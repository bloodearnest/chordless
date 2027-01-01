/**
 * What is playing is stopped by the person, with the stop button, and by nothing else
 * (docs/ROUTING.md, "The media player"). The page loading again would stop it: this asks first.
 */
import { t } from '../text.ts'
import { toast } from '../toast.ts'

/** Whether the media player has a song playing (it says so with its `active` attribute) */
export function isPlayerActive(): boolean {
  return document.querySelector('media-player')?.hasAttribute('active') ?? false
}

/**
 * For a page that wants to load again by itself: while something plays, offer it instead.
 * @returns whether it was held back
 */
export function holdReloadWhilePlaying(reload: () => void): boolean {
  if (!isPlayerActive()) return false
  toast(t('toast-reload-held'), {
    kind: 'error',
    details: t('toast-reload-held-details'),
    action: { label: t('action-reload'), run: reload },
  })
  return true
}
