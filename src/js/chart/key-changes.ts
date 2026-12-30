/**
 * The keys a song is sung in, where it changes key (docs/KEY_CHANGES.md). They are read from its chart, whose sections say the key they are
 * in after a `{keychange}`, and are not stored: a chart moved to another key has moved them with it (`transposeSong`). Pure.
 */
import type { ParsedChart } from '../data-types.ts'
import { getKeyOffset } from './transpose.ts'

/** A chart, as far as its keys go */
export type KeyedChart = Pick<ParsedChart, 'sections' | 'metadata'>

/** How far it is from one key to another, by the nearer way: -6 to 5 semitones. None between two names of one key (F♯ and G♭) */
export function stepBetween(from: string | null | undefined, to: string | null | undefined) {
  return ((getKeyOffset(from, to) + 18) % 12) - 6
}

/** The keys a song goes through as its chart is written, its own first: one, for nearly all songs. None where it says no key */
export function keysOf({ sections, metadata }: KeyedChart): string[] {
  if (!metadata.key) return []
  const keys = [metadata.key]
  for (const { key = metadata.key } of sections) {
    if (stepBetween(keys.at(-1), key)) keys.push(key)
  }
  return keys
}

/** Whether a song changes key. It has no pads then: nothing says which section is being sung */
export function changesKey(chart: KeyedChart | null | undefined): boolean {
  return Boolean(chart) && keysOf(chart as KeyedChart).length > 1
}
