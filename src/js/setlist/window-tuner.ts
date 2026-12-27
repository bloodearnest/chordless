/**
 * How far ahead of the song in view songs are drawn, tuned to the device (docs/LAZY_SONGS.md): a
 * device that draws a song without a long frame is given a wider window, so that a swipe never shows a
 * song being drawn; one that stutters as songs are drawn is given a narrower one.
 */

import { LONG_FRAME_MS } from '../telemetry/frames.ts'

/** How many songs are drawn either side of the one in view, and how many are kept either side */
export interface WindowLevel {
  ahead: number
  keep: number
}

/** Narrowest first. `keep` is always more than `ahead`, so that going back and forth draws nothing again */
export const WINDOW_LEVELS: readonly WindowLevel[] = [
  { ahead: 1, keep: 2 },
  { ahead: 2, keep: 4 },
  { ahead: 3, keep: 5 },
]

/** Where a device with no history starts: the widest, which steps down if the device cannot keep up */
export const DEFAULT_WINDOW_LEVEL = WINDOW_LEVELS.length - 1

/** The widest the window gets: a long setlist drawn whole was slow, which is memory (docs/LAZY_SONGS.md) */
export const MAX_WINDOW_LEVEL = WINDOW_LEVELS.length - 1

/** How many of the last songs drawn are looked at to decide the device is struggling */
const RECENT = 10
/** Long frames among those that take the window one step in */
const LONG_TO_STEP_DOWN = 3
/** Songs drawn without a long frame before the window is widened a step */
const CLEAN_TO_STEP_UP = 60
/** Each step in makes widening again that much more to ask for, up to this many times as much */
const MAX_PATIENCE = 8
/** A gap this long is the page having been in the background, not a slow frame */
const SUSPENDED_MS = 1000

/** Whether the window is left to the tuner, or pinned at a level (Preferences) */
export type WindowSetting = 'auto' | 0 | 1 | 2

export class WindowTuner {
  level: number
  readonly #changed: (level: number) => void
  #recent: boolean[] = []
  #clean = 0
  #patience = 1

  constructor(level: number, changed: (level: number) => void = () => undefined) {
    this.level = Math.min(Math.max(Math.trunc(level) || 0, 0), MAX_WINDOW_LEVEL)
    this.#changed = changed
  }

  /**
   * The time between two frames that came one after the other as songs were being drawn: a frame
   * that took long is a song that was dear to draw. Returns whether the level changed.
   */
  observe(gapMs: number): boolean {
    if (gapMs >= SUSPENDED_MS) return false
    const long = gapMs >= LONG_FRAME_MS
    this.#recent.push(long)
    if (this.#recent.length > RECENT) this.#recent.shift()
    if (long) {
      this.#clean = 0
      if (this.level > 0 && this.#recent.filter(Boolean).length >= LONG_TO_STEP_DOWN) {
        return this.#move(this.level - 1, true)
      }
      return false
    }
    this.#clean++
    if (this.level < MAX_WINDOW_LEVEL && this.#clean >= CLEAN_TO_STEP_UP * this.#patience) {
      return this.#move(this.level + 1, false)
    }
    return false
  }

  #move(level: number, down: boolean): boolean {
    this.level = level
    this.#recent = []
    this.#clean = 0
    // (a device that struggled is asked for longer before it is trusted with a wider window again)
    if (down) this.#patience = Math.min(this.#patience * 2, MAX_PATIENCE)
    this.#changed(level)
    return true
  }
}

/** The window to use: the tuner's level, or the one pinned in Preferences */
export function windowLevel(setting: WindowSetting, learned: number): WindowLevel {
  const index = setting === 'auto' ? learned : setting
  return WINDOW_LEVELS[Math.min(Math.max(index, 0), MAX_WINDOW_LEVEL)] as WindowLevel
}
