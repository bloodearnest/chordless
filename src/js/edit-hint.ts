/**
 * What to do in edit mode, said as it is turned on (docs/CHART_EDITOR.md, "Press and hold"): a hold cannot be seen, so it is told. Until it is
 * told not to on this device; and it goes once something was held, or edit mode is left, as it may be over what comes next.
 */

import { AnnotationRequestEvent } from '../components/song-section.ts'
import { pressedBy } from './long-press.ts'
import { getEditHint, setEditHint } from './preferences.ts'
import { t } from './text.ts'
import { dismissToast, toast } from './toast.ts'

let shown = ''

export function hideEditHint(): void {
  if (shown) dismissToast(shown)
  shown = ''
}

/** `of`: what holding a line is for on the page (the library has no annotations) */
export function showEditHint(of: 'line' | 'chords'): void {
  if (!getEditHint()) return
  shown = t(of === 'line' ? 'edit-hint-line' : 'edit-hint-chords', { by: pressedBy() })
  toast(shown, { action: { label: t('edit-hint-off'), run: () => setEditHint(false) } })
  window.addEventListener(AnnotationRequestEvent.type, hideEditHint, { once: true })
}
