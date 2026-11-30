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
  'font_ui',
  'font_lyrics',
  'font_chords',
  'font_annotations',
] as const
