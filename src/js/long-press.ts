/**
 * Pressing and holding what a tap would be too easy to do by accident (docs/ANNOTATIONS.md, "Making annotations"): scrolling, swiping and stray
 * taps do nothing. The hold is given up on moving more than a few pixels, a second finger, or lifting early. A right click is one too.
 *
 * What is held is then clicked (`click()`), as the keyboard clicks it: its own listener does the rest, and leaves alone a click that a
 * finger or a mouse made (`isTap`).
 */

export const HOLD_MS = 500
const SLOP_PX = 8

/** Whether a click was made by a finger or a mouse, not by the keyboard or a hold */
export const isTap = (event: Event): boolean => (event as MouseEvent).detail > 0

/** What to say makes a press here (`$by` of the texts): a right click with a mouse or a trackpad, though a hold does too; else a hold */
export const pressedBy = (): 'mouse' | 'touch' =>
  window.matchMedia('(hover: hover) and (pointer: fine)').matches ? 'mouse' : 'touch'

/** `targetOf`: what a press at this event is on, or nothing where it is on none (or not to be pressed now) */
export function listenForLongPress(
  root: EventTarget,
  targetOf: (event: Event) => HTMLElement | null | undefined
): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let start = { x: 0, y: 0 }
  let held = false

  const cancel = () => clearTimeout(timer)
  // (the click as the finger lifts would fold a title, or close what the hold opened)
  const swallow = (event: Event) => {
    if (!isTap(event)) return
    event.stopPropagation()
    event.preventDefault()
  }
  const press = (target: HTMLElement) => {
    cancel()
    window.addEventListener('click', swallow, { capture: true })
    window.addEventListener(
      'pointerdown',
      () => window.removeEventListener('click', swallow, { capture: true }),
      { capture: true, once: true }
    )
    target.click()
  }

  root.addEventListener('pointerdown', event => {
    const { isPrimary, button, clientX, clientY } = event as PointerEvent
    cancel()
    held = false
    const target = isPrimary && button === 0 && targetOf(event)
    if (!target) return
    start = { x: clientX, y: clientY }
    timer = setTimeout(() => {
      held = true
      navigator.vibrate?.(20)
      press(target)
    }, HOLD_MS)
  })
  root.addEventListener('pointermove', event => {
    const { clientX, clientY } = event as PointerEvent
    if (Math.hypot(clientX - start.x, clientY - start.y) > SLOP_PX) cancel()
  })
  for (const type of ['pointerup', 'pointercancel']) root.addEventListener(type, cancel)

  // A right click, the menu key, and a long touch on Android, which may come just before the timer or after it
  root.addEventListener('contextmenu', event => {
    const target = targetOf(event)
    if (!target) return
    event.preventDefault()
    if (!held) press(target)
  })
}
