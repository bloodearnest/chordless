import {
  type ChartColours,
  type ChartTheme,
  TEXT_COLOURS,
  TEXT_VARIABLES,
} from './chart-colours.ts'
import { tintColours } from './chord-tint.ts'
import { FONT_AREAS, type FontArea, fontFamily } from './fonts.ts'
import { AppearancePreferenceEvent, getChartColours, getFontChoice } from './preferences.ts'

/**
 * Puts the reader's chart colours and font choices on the page, as CSS variables on <html> (which
 * inherit into every component's shadow DOM):
 *
 *   --lyrics-color                      the lyrics (set only while chosen: else --text-color)
 *   --chord-color, --annotation-private-color, --annotation-shared-color
 *                                       the reader's colour in place of the theme's, while chosen
 *   --chord-tint-bg, --chord-tint-ink   set only while a chord tint is chosen
 *   --annotation-tint-bg, --annotation-tint-ink
 *                                       set only while an annotation tint is chosen
 *   --font-family-base                  the UI (the app's own unless chosen)
 *   --font-family-lyrics                the lyrics (follows the UI unless chosen)
 *   --font-family-chords                the chords (their own stack unless chosen)
 *   --font-family-annotation            annotations (the handwriting unless chosen)
 *
 * The colours are chosen for each theme, so the theme manager calls this whenever it sets one (with
 * the theme's own values, which a colour taken off goes back to); a change of choice (Preferences) is
 * heard here and applied at once, with no reload.
 */

const FAMILY_VARIABLES: Record<FontArea, string> = {
  ui: '--font-family-base',
  lyrics: '--font-family-lyrics',
  chords: '--font-family-chords',
  annotations: '--font-family-annotation',
}

/** The theme on show: the theme manager sets color-scheme to it */
function shownTheme(root: HTMLElement): ChartTheme {
  return root.style.colorScheme === 'dark' ? 'dark' : 'light'
}

/** The font variables this has set, so "default" takes off only those (not a family set otherwise) */
const setByChoice = new Set<FontArea>()

/**
 * The variables of the theme on show, as the theme manager last set them (it sets one before the
 * first paint: until then, the stylesheet's light values are used, and a tint's ink is the fallback)
 */
let themeValues: Record<string, string> = {}

function setTint(
  root: HTMLElement,
  prefix: string,
  colours: { background: string; ink: string } | null
): void {
  if (colours) {
    root.style.setProperty(`--${prefix}-bg`, colours.background)
    root.style.setProperty(`--${prefix}-ink`, colours.ink)
  } else {
    root.style.removeProperty(`--${prefix}-bg`)
    root.style.removeProperty(`--${prefix}-ink`)
  }
}

function applyColours(root: HTMLElement, theme: ChartTheme, colours: ChartColours): void {
  for (const field of TEXT_COLOURS) {
    const name = TEXT_VARIABLES[field]
    const chosen = colours[field]
    if (chosen) root.style.setProperty(`--${name}`, chosen)
    else if (themeValues[name]) root.style.setProperty(`--${name}`, themeValues[name])
    else root.style.removeProperty(`--${name}`)
  }

  const chord = colours.chords
  setTint(
    root,
    'chord-tint',
    tintColours(
      colours.chord_tint ?? '',
      theme,
      chord ?? (themeValues['chord-color'] as string),
      !!chord
    )
  )

  // (one ink for both kinds of annotation would lose the difference between them, so each keeps its
  // own colour on the tint, changed only where the theme's does not read there)
  const tint = colours.annotation_tint ?? ''
  const annotation = (field: 'annotation_private' | 'annotation_shared') => {
    const chosen = colours[field]
    return tintColours(
      tint,
      theme,
      chosen ?? (themeValues[TEXT_VARIABLES[field]] as string),
      !!chosen
    )
  }
  const privateNote = annotation('annotation_private')
  const sharedNote = annotation('annotation_shared')
  setTint(root, 'annotation-tint', privateNote)
  if (sharedNote) root.style.setProperty('--annotation-shared-tint-ink', sharedNote.ink)
  else root.style.removeProperty('--annotation-shared-tint-ink')
}

export function applyAppearance(theme?: Record<string, string>): void {
  if (theme) themeValues = theme
  const root = document.documentElement
  const shown = shownTheme(root)

  applyColours(root, shown, getChartColours(shown))

  for (const area of FONT_AREAS) {
    const family = fontFamily(getFontChoice(area))
    if (family) {
      root.style.setProperty(FAMILY_VARIABLES[area], family)
      setByChoice.add(area)
    } else if (setByChoice.delete(area)) {
      root.style.removeProperty(FAMILY_VARIABLES[area])
    }
  }
}

window.addEventListener(AppearancePreferenceEvent.type, () => applyAppearance())
