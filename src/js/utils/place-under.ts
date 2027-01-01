import { frameBounds } from './frame.ts'

const MARGIN = 8

/** Put a popup that is open under what it was opened from, or over it if there is more room there, kept within the screen */
export function placeUnder(popup: HTMLElement, from: HTMLElement): void {
  const button = from.getBoundingClientRect()
  const height = popup.offsetHeight
  const below = window.innerHeight - button.bottom - MARGIN
  const above = button.top - MARGIN
  const wanted = below >= height || below >= above ? button.bottom + 4 : button.top - height - 4
  const top = Math.max(MARGIN, Math.min(wanted, window.innerHeight - height - MARGIN))
  const frame = frameBounds()
  const left = Math.max(
    frame.left + MARGIN,
    Math.min(button.left, frame.right - popup.offsetWidth - MARGIN)
  )
  popup.style.top = `${top}px`
  popup.style.left = `${left}px`
}
