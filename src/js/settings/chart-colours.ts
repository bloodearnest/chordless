/**
 * The reader's own colours for a chart (Preferences, Accessibility): the lyrics, the chords, private and
 * shared annotations, and a tint behind the chords and behind annotations. Each theme has its own set,
 * because a colour that reads on the light paper rarely reads on the dark. Anything not chosen is the
 * theme's own (a tint: none). The backgrounds, the header and the app's own text stay the theme's.
 *
 * Kept on the device as a JSON document per theme (`chart_colours_light`, `chart_colours_dark`).
 */

import { contrastRatio, LEGACY_TINTS, MIN_CONTRAST, normaliseTint } from './chord-tint.ts'

export type ChartTheme = 'light' | 'dark'

/** The colours of text: a #rrggbb each, or absent for the theme's */
export const TEXT_COLOURS = ['lyrics', 'chords', 'annotation_private', 'annotation_shared'] as const
export type TextColour = (typeof TEXT_COLOURS)[number]

/** The tints: a preset's id or a #rrggbb each, or absent for none */
export const TINTS = ['chord_tint', 'annotation_tint'] as const
export type Tint = (typeof TINTS)[number]

export type ChartColours = Partial<Record<TextColour | Tint, string>>

/** The theme variable each text colour takes the place of */
export const TEXT_VARIABLES: Record<TextColour, string> = {
  lyrics: 'lyrics-color',
  chords: 'chord-color',
  annotation_private: 'annotation-private-color',
  annotation_shared: 'annotation-shared-color',
}

/** The preference key a theme's colours are kept under */
export const chartColoursKey = (theme: ChartTheme): string => `chart_colours_${theme}`

const HEX = /^#[0-9a-f]{6}$/i

function hex(value: unknown): string | undefined {
  return typeof value === 'string' && HEX.test(value.trim())
    ? value.trim().toLowerCase()
    : undefined
}

/** Only what is a choice: unknown fields, and values that are not a colour or a preset, are dropped */
export function normaliseChartColours(value: unknown): ChartColours {
  const colours: ChartColours = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return colours
  const record = value as Record<string, unknown>
  for (const field of TEXT_COLOURS) {
    const colour = hex(record[field])
    if (colour) colours[field] = colour
  }
  for (const field of TINTS) {
    const tint = typeof record[field] === 'string' ? normaliseTint(record[field] as string) : ''
    if (tint) colours[field] = tint
  }
  return colours
}

/**
 * A theme's colours from what is stored. Where a theme has none yet, the chord highlight chosen before
 * there was a set per theme (`chord_tint`, one for both) is carried over: a preset that has gone becomes
 * its own colour in that theme, so nobody's chart changes.
 */
export function readChartColours(
  stored: string | null,
  theme: ChartTheme,
  legacyChordTint: string | null
): ChartColours {
  if (stored !== null) {
    try {
      return normaliseChartColours(JSON.parse(stored))
    } catch {
      return {}
    }
  }
  const tint = legacyTint(legacyChordTint, theme)
  return tint ? { chord_tint: tint } : {}
}

/** The single chord highlight of before, as this theme's tint ('' for none) */
export function legacyTint(stored: string | null | undefined, theme: ChartTheme): string {
  const value = (stored ?? '').trim().toLowerCase()
  const gone = LEGACY_TINTS.find(preset => preset.id === value)
  return gone ? gone[theme] : normaliseTint(value)
}

/** What is stored for a theme's colours (only the choices, in a fixed order) */
export function writeChartColours(colours: ChartColours): string {
  return JSON.stringify(normaliseChartColours(colours))
}

/** Whether text in one #rrggbb colour reads on another (WCAG AA) */
export const readsOn = (text: string, background: string): boolean =>
  contrastRatio(text, background) >= MIN_CONTRAST

/**
 * Whether two colours are so near each other that they look the same (the "redmean" distance, a
 * cheap stand-in for how far apart the eye sees them). The defaults are well apart; the shape of a
 * shared annotation tells the two kinds apart even where the colours do not.
 */
export function tooAlike(a: string, b: string): boolean {
  const rgb = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16))
  const [r1, g1, b1] = rgb(a) as [number, number, number]
  const [r2, g2, b2] = rgb(b) as [number, number, number]
  const mean = (r1 + r2) / 2
  const distance = Math.sqrt(
    (2 + mean / 256) * (r1 - r2) ** 2 +
      4 * (g1 - g2) ** 2 +
      (2 + (255 - mean) / 256) * (b1 - b2) ** 2
  )
  return distance < 100
}
