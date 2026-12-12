/** The settings that are the person's and not the device's (what they play, how the chart reads): kept apart so the Worker can know them */
export const PERSONAL_PREFERENCE_KEYS = [
  'musician_type',
  'section_defaults',
  'enable_capo',
  'enabled_capo',
  'enable_pitch',
  'pitch',
  'tuning',
  // (the chord highlight of before, for both themes: read until a theme's chart colours are saved)
  'chord_tint',
  'chart_colours_light',
  'chart_colours_dark',
  // (how the chart is written: Nashville numbers, unicode accidentals, plain note names, the Real Book lead sheet style)
  'use-nashville',
  'nashville-minor',
  'use-unicode-accidentals',
  'note-names',
  'lead-sheet-real-book',
] as const

/**
 * Settings an earlier build synced and none does now, so the Worker takes them from a device that still sends them and
 * leaves them out (the fonts are the device's: a phone and a tablet are read at different distances)
 */
export const RETIRED_PREFERENCE_KEYS: readonly string[] = [
  'font_ui',
  'font_lyrics',
  'font_chords',
  'font_annotations',
]
