import { css } from 'lit'
import { isTap, pressedBy } from '../js/long-press.ts'
import type { ChordPlace } from '../js/sheet-chords.ts'
import { t } from '../js/text.ts'
import type { ChordFrame } from '../js/typed-chord.ts'

/** In edit mode, a chord that is on the song's lead sheet was pressed and held, to change it (docs/CHART_EDITOR.md, "Changing chords") */
export class ChordPressEvent extends Event {
  static readonly type = 'chord:press'
  readonly at: ChordPlace['at']
  /** The chord as it is shown */
  readonly shown: string
  readonly frame: ChordFrame
  /** What it was pressed on, to open the picker beside */
  readonly element: HTMLElement
  constructor(element: HTMLElement, { at }: ChordPlace, frame: ChordFrame) {
    super(ChordPressEvent.type, { bubbles: true, composed: true })
    this.at = at
    this.shown = (element.textContent as string).trim()
    this.frame = frame
    this.element = element
  }
}

/** The click of a chord's button: from a hold (`listenForLongPress`) or the keyboard. A tap is too easily made by accident, and does nothing */
export function pressChord(event: Event, place: ChordPlace, frame: ChordFrame): void {
  if (isTap(event)) return
  const button = event.currentTarget as HTMLElement
  button.dispatchEvent(new ChordPressEvent(button, place, frame))
}

/** The name of a chord that can be pressed, for a screen reader */
export const chordPressLabel = (): string => t('chord-press', { by: pressedBy() })

/** A chord that can be pressed: `<button class="chord-press">` in the place of the chord, which it takes no more room than */
export const chordPressStyles = css`
  .chord-press {
    all: unset;
    position: relative;
    cursor: pointer;
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
    border-radius: 3px;
    outline: 1px dashed color-mix(in srgb, currentColor 45%, transparent);
    outline-offset: 1px;
  }

  /* (a finger needs more than the letters: the room above and beside them) */
  .chord-press::after {
    content: '';
    position: absolute;
    inset: -0.5rem -0.4rem -0.15rem;
  }

  .chord-press:hover {
    outline-style: solid;
  }

  .chord-press:focus-visible {
    outline: 2px solid var(--focus-ring, #3498db);
  }

  .chord-press.changed {
    background: color-mix(in srgb, var(--color-warning, #f1c40f) 35%, transparent);
    outline: 1px solid var(--color-warning, #d4a017);
  }
`

declare global {
  interface GlobalEventHandlersEventMap {
    [ChordPressEvent.type]: ChordPressEvent
  }
}
