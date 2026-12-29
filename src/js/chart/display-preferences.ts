import { ContextProvider, createContext } from '@lit/context'
import {
  AccidentalsPreferenceEvent,
  CapoPreferenceEvent,
  getCapoPreference,
  getNashvilleMinor,
  getNoteNames,
  getPitchControlsPreference,
  getPitchPreference,
  getRealBookPreference,
  getTuningPreference,
  getUseNashvilleNumbers,
  getUseUnicodeAccidentals,
  NashvilleMinorPreferenceEvent,
  NashvillePreferenceEvent,
  NoteNamesPreferenceEvent,
  PitchControlsEvent,
  PitchPreferenceEvent,
  RealBookPreferenceEvent,
  TuningPreferenceEvent,
} from '../settings/preferences.ts'
import type { PitchId } from './instrument-pitch.ts'
import type { NashvilleMinor, NoteNames } from './transpose.ts'
import type { Tuning } from './tuning.ts'

/**
 * How chords are shown, as a Lit context: {nashville, unicodeAccidentals, tuning}.
 *
 * Provided for the whole page from <html> as soon as this module loads, and
 * kept current as the preferences change. Consume it with
 *
 *   new ContextConsumer(this, { context: displayPreferencesContext, subscribe: true })
 *
 * (song-display does, and passes the values down to its sections and chords).
 */
/** How chords are shown */
export interface DisplayPreferences {
  nashville: boolean
  /** Where the numbers of a minor key count from */
  nashvilleMinor?: NashvilleMinor
  unicodeAccidentals: boolean
  /** Notes named by the key's scale (E♯ in F♯ major) or plainly (F) */
  noteNames?: NoteNames
  /** The device's tuning, when the capo and tuning controls are on (else standard): docs/PERSONAL_LAYER.md */
  tuning: Tuning
  /** The device's instrument pitch, when the pitch controls are on (else concert pitch) */
  pitch: PitchId
  /** Lead sheets engraved by hand, as in a Real Book (docs/LEAD_SHEETS.md) */
  realBook?: boolean
}

export const displayPreferencesContext = createContext<DisplayPreferences>(
  Symbol('display-preferences')
)

function current(): DisplayPreferences {
  return {
    nashville: getUseNashvilleNumbers(),
    nashvilleMinor: getNashvilleMinor(),
    unicodeAccidentals: getUseUnicodeAccidentals(),
    noteNames: getNoteNames(),
    tuning: getCapoPreference() ? getTuningPreference() : 0,
    pitch: getPitchControlsPreference() ? getPitchPreference() : 'concert',
    realBook: getRealBookPreference(),
  }
}

/** How chords are shown now (what the Worker is told, to draw a PDF the same way: docs/PRINTING.md) */
export function currentDisplayPreferences(): DisplayPreferences {
  return current()
}

const provider = new ContextProvider(document.documentElement, {
  context: displayPreferencesContext,
  initialValue: current(),
})

for (const type of [
  NashvillePreferenceEvent.type,
  NashvilleMinorPreferenceEvent.type,
  AccidentalsPreferenceEvent.type,
  NoteNamesPreferenceEvent.type,
  TuningPreferenceEvent.type,
  CapoPreferenceEvent.type,
  PitchControlsEvent.type,
  PitchPreferenceEvent.type,
  RealBookPreferenceEvent.type,
]) {
  window.addEventListener(type, () => provider.setValue(current()))
}

/**
 * Set how chords are shown, in place of what this device's preferences say: for the print page the Worker draws a PDF from
 * (src/js/print-page.ts), which is not a device of anyone's and is told how the person has theirs
 */
export function setDisplayPreferences(value: DisplayPreferences): void {
  provider.setValue(value)
}
