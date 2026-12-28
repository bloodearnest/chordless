/**
 * What to do in edit mode, said as it is turned on (docs/CHART_EDITOR.md, "Press and hold"): a hold cannot be seen, so it is told. Until it is
 * told not to on this device; and it goes once something was held, or edit mode is left, as it may be over what comes next.
 */

import { ChordPressEvent } from '../components/chord-press.ts'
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

/** `of`: what can be held on the page */
export function showEditHint(of: 'line' | 'chord'): void {
  if (!getEditHint()) return
  shown = t(of === 'line' ? 'edit-hint-line' : 'edit-hint-chord', { by: pressedBy() })
  toast(shown, { action: { label: t('edit-hint-off'), run: () => setEditHint(false) } })
  for (const type of [AnnotationRequestEvent.type, ChordPressEvent.type])
    window.addEventListener(type, hideEditHint, { once: true })
}
