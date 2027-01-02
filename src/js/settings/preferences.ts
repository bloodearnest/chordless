import '../storage-names.ts'
import { normalizePitch, type PitchId, pitchSemitones } from '../chart/instrument-pitch.ts'
import { DEFAULT_NASHVILLE_MINOR, type NashvilleMinor, type NoteNames } from '../chart/transpose.ts'
import { normalizeTuning, type Tuning } from '../chart/tuning.ts'
import { mirrorReports } from '../telemetry/background.ts'
import {
  type ChartColours,
  type ChartTheme,
  chartColoursKey,
  readChartColours,
  writeChartColours,
} from './chart-colours.ts'
import type { FontArea } from './fonts.ts'

/**
 * What the person plays (docs/PERSONAL_LAYER.md, "How I play it"): a preset over the switches below
 * (lyrics only to start, the capo and tuning controls, the instrument pitch controls), or `custom` when
 * they set the switches one by one. `general` is "Other": chords at concert pitch, no extra controls.
 */
const MUSICIAN_TYPES = ['general', 'singer', 'guitarist', 'transposing', 'custom'] as const
export type MusicianType = (typeof MUSICIAN_TYPES)[number]

/** What each type switches on: starting with lyrics only, the capo and tuning controls, the pitch controls */
const PRESETS: Record<
  Exclude<MusicianType, 'custom'>,
  { lyricsOnly: boolean; capo: boolean; pitch: boolean }
> = {
  singer: { lyricsOnly: true, capo: false, pitch: false },
  guitarist: { lyricsOnly: false, capo: true, pitch: false },
  transposing: { lyricsOnly: false, capo: false, pitch: true },
  general: { lyricsOnly: false, capo: false, pitch: false },
}

/** A type as it is stored: one of ours, or the `drummer` an earlier version had, which is a singer */
function readMusicianType(value: unknown): MusicianType | null {
  if (value === 'drummer') return 'singer'
  return MUSICIAN_TYPES.includes(value as MusicianType) ? (value as MusicianType) : null
}

/** What each part of a song shows by default, as stored: { all: 'all' | 'lyrics' | ... } */
export type SectionDefaults = Record<string, string>

/** The Nashville numbers preference changed (sent on window) */
export class NashvillePreferenceEvent extends Event {
  static readonly type = 'preferences:nashville-changed'
  readonly enabled: boolean
  constructor(enabled: boolean) {
    super(NashvillePreferenceEvent.type)
    this.enabled = enabled
  }
}

/** Where the Nashville numbers of a minor key count from changed (sent on window) */
export class NashvilleMinorPreferenceEvent extends Event {
  static readonly type = 'preferences:nashville-minor-changed'
  readonly minor: NashvilleMinor
  constructor(minor: NashvilleMinor) {
    super(NashvilleMinorPreferenceEvent.type)
    this.minor = minor
  }
}

/** The unicode accidentals preference changed (sent on window) */
export class AccidentalsPreferenceEvent extends Event {
  static readonly type = 'preferences:accidentals-changed'
  readonly enabled: boolean
  constructor(enabled: boolean) {
    super(AccidentalsPreferenceEvent.type)
    this.enabled = enabled
  }
}

/** Whether notes are named by the key's scale or plainly changed (sent on window) */
export class NoteNamesPreferenceEvent extends Event {
  static readonly type = 'preferences:note-names-changed'
  readonly names: NoteNames
  constructor(names: NoteNames) {
    super(NoteNamesPreferenceEvent.type)
    this.names = names
  }
}

/** The Real Book lead sheet style preference changed (sent on window) */
export class RealBookPreferenceEvent extends Event {
  static readonly type = 'preferences:real-book-changed'
  readonly enabled: boolean
  constructor(enabled: boolean) {
    super(RealBookPreferenceEvent.type)
    this.enabled = enabled
  }
}

/** Whether songs show the order they are sung in beside them changed (sent on window) */
export class StructureViewerEvent extends Event {
  static readonly type = 'preferences:structure-viewer-changed'
  readonly enabled: boolean
  constructor(enabled: boolean) {
    super(StructureViewerEvent.type)
    this.enabled = enabled
  }
}

/** The order beside a song was opened or closed on a phone (sent on window) */
export class StructureOpenEvent extends Event {
  static readonly type = 'preferences:structure-open-changed'
  readonly open: boolean
  constructor(open: boolean) {
    super(StructureOpenEvent.type)
    this.open = open
  }
}

/** The section display defaults changed (sent on window) */
export class SectionDefaultsEvent extends Event {
  static readonly type = 'preferences:section-defaults-changed'
  readonly musicianType: MusicianType
  readonly defaults: SectionDefaults | null
  constructor(musicianType: MusicianType, defaults: SectionDefaults | null) {
    super(SectionDefaultsEvent.type)
    this.musicianType = musicianType
    this.defaults = defaults
  }
}

/** The capo preference changed (sent on window) */
export class CapoPreferenceEvent extends Event {
  static readonly type = 'preferences:capo-changed'
  readonly enabled: boolean
  constructor(enabled: boolean) {
    super(CapoPreferenceEvent.type)
    this.enabled = enabled
  }
}
/** The instrument pitch controls were turned on or off (sent on window): docs/PERSONAL_LAYER.md */
export class PitchControlsEvent extends Event {
  static readonly type = 'preferences:pitch-controls-changed'
  readonly enabled: boolean
  constructor(enabled: boolean) {
    super(PitchControlsEvent.type)
    this.enabled = enabled
  }
}

/** The device's default instrument pitch changed (sent on window) */
export class PitchPreferenceEvent extends Event {
  static readonly type = 'preferences:pitch-changed'
  readonly pitch: PitchId
  constructor(pitch: PitchId) {
    super(PitchPreferenceEvent.type)
    this.pitch = pitch
  }
}

/** The device's default tuning changed (sent on window): docs/PERSONAL_LAYER.md */
export class TuningPreferenceEvent extends Event {
  static readonly type = 'preferences:tuning-changed'
  readonly tuning: Tuning
  constructor(tuning: Tuning) {
    super(TuningPreferenceEvent.type)
    this.tuning = tuning
  }
}
/** The keep-the-screen-awake preference changed (sent on window) */
export class KeepAwakePreferenceEvent extends Event {
  static readonly type = 'preferences:keep-awake-changed'
  readonly enabled: boolean
  constructor(enabled: boolean) {
    super(KeepAwakePreferenceEvent.type)
    this.enabled = enabled
  }
}
/** The anonymous usage reports preference changed (sent on window) */
export class TelemetryPreferenceEvent extends Event {
  static readonly type = 'preferences:telemetry-changed'
  readonly enabled: boolean
  constructor(enabled: boolean) {
    super(TelemetryPreferenceEvent.type)
    this.enabled = enabled
  }
}
/** The chord highlight or a font choice changed (sent on window); see appearance.ts */
export class AppearancePreferenceEvent extends Event {
  static readonly type = 'preferences:appearance-changed'
  constructor() {
    super(AppearancePreferenceEvent.type)
  }
}
/** The longest the screen is kept awake with no touch changed (sent on window) */
export class KeepAwakeLimitEvent extends Event {
  static readonly type = 'preferences:keep-awake-limit-changed'
  readonly minutes: number
  constructor(minutes: number) {
    super(KeepAwakeLimitEvent.type)
    this.minutes = minutes
  }
}
/** The longest the screen is kept awake with no touch, in minutes: 0 is no limit */
export const KEEP_AWAKE_LIMITS = [15, 30, 60, 120, 240, 0] as const
export const DEFAULT_KEEP_AWAKE_MINUTES = 30

interface PreferenceSpec<T> {
  /** Where it is kept (the first), and older keys it is also read from and written to */
  keys: readonly string[]
  /** The value from what is stored under each key (null where nothing is) */
  read(stored: (string | null)[]): T
  /** The value as it is stored */
  write(value: T): string
  /** The value when storage cannot be asked */
  blocked: T
  /** The event that says it changed (sent on window), if one does */
  changed?(value: T): Event
  /** Whether a value that cannot be saved is kept in memory for now (yes, unless said) */
  remember?: boolean
}

/**
 * A preference kept in localStorage. Read afresh each time (another tab may have changed it); a
 * value that cannot be saved (storage is blocked or full) is kept in memory until the page is
 * left, so a change still works for now.
 */
function definePreference<T>(spec: PreferenceSpec<T>) {
  let unsaved: { value: T } | null = null
  return {
    get(): T {
      if (unsaved) return unsaved.value
      try {
        return spec.read(spec.keys.map(key => localStorage.getItem(key)))
      } catch {
        return spec.blocked
      }
    },
    set(value: T): void {
      try {
        for (const key of spec.keys) localStorage.setItem(key, spec.write(value))
        unsaved = null
      } catch (error) {
        console.error(`Failed to save the preference ${spec.keys[0]}`, error)
        if (spec.remember !== false) unsaved = { value }
      }
      if (spec.changed) window.dispatchEvent(spec.changed(value))
    },
  }
}

/** A switch stored as '1' or '0' (and read as 'true' too), off until it is turned on unless `byDefault` */
const flag = (key: string, changed: (on: boolean) => Event, byDefault = false) =>
  definePreference<boolean>({
    keys: [key],
    read: ([stored]) => (stored ? stored === '1' || stored === 'true' : byDefault),
    write: on => (on ? '1' : '0'),
    blocked: byDefault,
    changed,
  })

const nashville = flag('use-nashville', on => new NashvillePreferenceEvent(on))
const nashvilleMinor = definePreference<NashvilleMinor>({
  keys: ['nashville-minor'],
  read: ([stored]) => (stored === 'tonic' ? 'tonic' : DEFAULT_NASHVILLE_MINOR),
  write: minor => minor,
  blocked: DEFAULT_NASHVILLE_MINOR,
  changed: minor => new NashvilleMinorPreferenceEvent(minor),
})
const accidentals = flag('use-unicode-accidentals', on => new AccidentalsPreferenceEvent(on))
const noteNames = definePreference<NoteNames>({
  keys: ['note-names'],
  read: ([stored]) => (stored === 'plain' ? 'plain' : 'scale'),
  write: names => names,
  blocked: 'scale',
  changed: names => new NoteNamesPreferenceEvent(names),
})
const realBook = flag('lead-sheet-real-book', on => new RealBookPreferenceEvent(on))
const structureViewer = flag('structure-viewer', on => new StructureViewerEvent(on), true)
const structureOpen = flag('structure-viewer-open', open => new StructureOpenEvent(open))
// (what to do in edit mode is said each time it is turned on, until the person has it stop)
const editHint = definePreference<boolean>({
  keys: ['edit-hint'],
  read: ([stored]) => stored !== '0',
  write: on => (on ? '1' : '0'),
  blocked: true,
})

const MUSICIAN_TYPE_KEY = 'musician_type'
const musicianType = definePreference<MusicianType>({
  keys: [MUSICIAN_TYPE_KEY],
  read: ([stored]) => readMusicianType(stored) ?? 'general',
  write: type => type,
  blocked: 'general',
})

const EVERYTHING: SectionDefaults = { all: 'all' }
const sectionDefaults = definePreference<SectionDefaults>({
  keys: ['section_defaults'],
  read: ([stored]) => {
    const value: unknown = JSON.parse(stored ?? 'null')
    return value && typeof value === 'object' ? (value as SectionDefaults) : EVERYTHING
  },
  write: defaults => JSON.stringify(defaults),
  blocked: EVERYTHING,
})

// (kept under two keys: 'enable_capo' is the older)
const capo = definePreference<boolean>({
  keys: ['enable_capo', 'enabled_capo'],
  read: stored => stored.some(value => value === 'true' || value === '1'),
  write: on => (on ? 'true' : 'false'),
  blocked: false,
  changed: on => new CapoPreferenceEvent(on),
})

// The instrument pitch controls (a switch), and the device's default pitch (docs/PERSONAL_LAYER.md)
const pitchControls = definePreference<boolean>({
  keys: ['enable_pitch'],
  read: ([stored]) => stored === 'true' || stored === '1',
  write: on => (on ? 'true' : 'false'),
  blocked: false,
  changed: on => new PitchControlsEvent(on),
})
const pitch = definePreference<PitchId>({
  keys: ['pitch'],
  read: ([stored]) => normalizePitch(stored),
  write: id => id,
  blocked: 'concert',
  changed: id => new PitchPreferenceEvent(id),
})

// The tuning of a guitar, the device's default (docs/PERSONAL_LAYER.md): standard until chosen
const tuning = definePreference<Tuning>({
  keys: ['tuning'],
  read: ([stored]) => normalizeTuning(stored),
  write: semitones => String(semitones),
  blocked: 0,
  changed: semitones => new TuningPreferenceEvent(semitones),
})

// A song starts at its top when swiped to (on unless turned off): the one left is put back
// to its top once it is out of sight
const scrollToTopOnSwipe = definePreference<boolean>({
  keys: ['scroll_to_top_on_swipe'],
  read: ([stored]) => stored !== 'false',
  write: on => (on ? 'true' : 'false'),
  blocked: true,
})

// How far ahead of the song in view songs are drawn (docs/LAZY_SONGS.md): 'auto' lets the page tune it
// to the device (what it settled on is kept below), or a level is pinned: 0 narrowest, 2 widest
const windowSetting = definePreference<'auto' | 0 | 1 | 2>({
  keys: ['setlist_window'],
  read: ([stored]) =>
    stored === '0' || stored === '1' || stored === '2' ? (Number(stored) as 0 | 1 | 2) : 'auto',
  write: value => String(value),
  blocked: 'auto',
})

// The level the page's tuning settled on for this device, so that a slow device does not learn it again
// every time a setlist is opened (2, the widest, until it has had to step down)
const learnedWindowLevel = definePreference<number>({
  keys: ['setlist_window_learned'],
  read: ([stored]) => (stored === '0' || stored === '1' ? Number(stored) : 2),
  write: level => String(level),
  blocked: 2,
  remember: false,
})

const keepAwake = definePreference<boolean>({
  keys: ['keep_screen_awake'],
  read: ([stored]) => stored !== 'false',
  write: on => (on ? 'true' : 'false'),
  blocked: true,
  changed: on => new KeepAwakePreferenceEvent(on),
})

// On unless turned off (docs/OBSERVABILITY.md). Where storage cannot be read it is off: nothing is
// sent that the person might have refused, and the id the reports carry could not be kept anyway.
const telemetry = definePreference<boolean>({
  keys: ['telemetry'],
  read: ([stored]) => stored !== 'false' && stored !== '0',
  write: on => (on ? 'true' : 'false'),
  blocked: false,
  changed: on => new TelemetryPreferenceEvent(on),
})

const isKeepAwakeLimit = (minutes: number) =>
  (KEEP_AWAKE_LIMITS as readonly number[]).includes(minutes)
const keepAwakeMinutes = definePreference<number>({
  keys: ['keep_awake_minutes'],
  read: ([stored]) =>
    stored !== null && isKeepAwakeLimit(Number(stored))
      ? Number(stored)
      : DEFAULT_KEEP_AWAKE_MINUTES,
  write: minutes => String(minutes),
  blocked: DEFAULT_KEEP_AWAKE_MINUTES,
  changed: minutes => new KeepAwakeLimitEvent(minutes),
})

// How the chart reads (appearance.ts checks the values: a preset's id, a #rrggbb, a font's id)
const textPreference = (key: string, none: string) =>
  definePreference<string>({
    keys: [key],
    read: ([stored]) => stored ?? none,
    write: value => value,
    blocked: none,
    changed: () => new AppearancePreferenceEvent(),
  })
// (until a theme's colours are first saved, its chord highlight is the one chosen for both before)
const LEGACY_CHORD_TINT_KEY = 'chord_tint'
const chartColours = (theme: ChartTheme) =>
  definePreference<ChartColours>({
    keys: [chartColoursKey(theme)],
    read: ([stored]) =>
      readChartColours(
        stored ?? null,
        theme,
        stored == null ? localStorage.getItem(LEGACY_CHORD_TINT_KEY) : null
      ),
    write: writeChartColours,
    blocked: {},
    changed: () => new AppearancePreferenceEvent(),
  })
const chartColoursByTheme: Record<ChartTheme, ReturnType<typeof chartColours>> = {
  light: chartColours('light'),
  dark: chartColours('dark'),
}
const fontUi = textPreference('font_ui', 'default')
const fontLyrics = textPreference('font_lyrics', 'default')
const fontChords = textPreference('font_chords', 'default')
const fontCues = textPreference('font_cues', 'default')

const setupDone = definePreference<boolean>({
  keys: ['setup-done'],
  read: ([stored]) => stored === '1',
  write: () => '1',
  // (it cannot be asked again; and so there is nothing to remember)
  blocked: true,
  remember: false,
})

/** A theme's chart colours (chart-colours.ts): only what the reader has chosen */
export const getChartColours = (theme: ChartTheme): ChartColours => chartColoursByTheme[theme].get()
export const setChartColours = (theme: ChartTheme, colours: ChartColours) =>
  chartColoursByTheme[theme].set(colours)

/** The font for the UI, the lyrics or the chords: an id from fonts.ts */
const fontChoices = {
  ui: fontUi,
  lyrics: fontLyrics,
  chords: fontChords,
  cues: fontCues,
}
export const getFontChoice = (area: FontArea): string => fontChoices[area].get()
export const setFontChoice = (area: FontArea, id: string) => fontChoices[area].set(id)

export const getUseNashvilleNumbers = (): boolean => nashville.get()
export const setUseNashvilleNumbers = (value: boolean) => nashville.set(!!value)

/** Where the Nashville numbers of a minor key count from: the relative major (the original system, and the default) or the minor tonic */
export const getNashvilleMinor = (): NashvilleMinor => nashvilleMinor.get()
export const setNashvilleMinor = (value: NashvilleMinor) => nashvilleMinor.set(value)

export const getUseUnicodeAccidentals = (): boolean => accidentals.get()
export const setUseUnicodeAccidentals = (value: boolean) => accidentals.set(!!value)

/** How notes are named: by the key's scale (E♯ in F♯ major, the default) or plainly (F): docs/TRANSPOSING.md */
export const getNoteNames = (): NoteNames => noteNames.get()
export const setNoteNames = (value: NoteNames) =>
  noteNames.set(value === 'plain' ? 'plain' : 'scale')

/** Whether lead sheets are engraved by hand, in the style of a Real Book (docs/LEAD_SHEETS.md) */
export const getRealBookPreference = (): boolean => realBook.get()
export const setRealBookPreference = (value: boolean) => realBook.set(!!value)

/**
 * Whether a song in a setlist shows its structure beside it, with each section drawn once (docs/RECONCILE.md, "The structure viewer").
 * This device's own, as it is being tried out
 */
export const getStructureViewer = (): boolean => structureViewer.get()
export const setStructureViewer = (value: boolean) => structureViewer.set(!!value)

/** Whether that order is open on a phone, where it is closed to a button until it is asked for: the same for every song */
export const getStructureOpen = (): boolean => structureOpen.get()
export const setStructureOpen = (value: boolean) => structureOpen.set(!!value)

/** Whether turning edit mode on says what to press and hold (`edit-hint.ts`) */
export const getEditHint = (): boolean => editHint.get()
export const setEditHint = (value: boolean) => editHint.set(value)

/**
 * What the person plays: the type they chose, unless that is a preset and the switches have been
 * changed since (the capo control turned on elsewhere, say), when it is the preset the switches
 * now make, or `custom` if they make none. A person who set them one by one chose `custom`.
 */
export function getMusicianType(): MusicianType {
  const chosen = musicianType.get()
  if (chosen === 'custom') return chosen
  const switches = {
    lyricsOnly: getLyricsOnlyPreference(),
    capo: getCapoPreference(),
    pitch: getPitchControlsPreference(),
  }
  const matching = (Object.keys(PRESETS) as Exclude<MusicianType, 'custom'>[]).find(
    type =>
      PRESETS[type].lyricsOnly === switches.lyricsOnly &&
      PRESETS[type].capo === switches.capo &&
      PRESETS[type].pitch === switches.pitch
  )
  return matching ?? 'custom'
}

/**
 * Choose what the person plays, which sets the switches it stands for (a type of `custom` leaves them
 * as they are, to be set one by one)
 */
export function setMusicianType(value: string) {
  const type = readMusicianType(value) ?? 'general'
  musicianType.set(type)
  if (type === 'custom') return
  setCapoPreference(PRESETS[type].capo)
  setPitchControlsPreference(PRESETS[type].pitch)
  keepLyricsOnly(PRESETS[type].lyricsOnly, type)
}

/** Whether a song's sections start with only the lyrics shown, a switch of what is played */
export const getLyricsOnlyPreference = (): boolean => sectionDefaults.get().all === 'lyrics'
export const setLyricsOnlyPreference = (on: boolean) => keepLyricsOnly(on, getMusicianType())

function keepLyricsOnly(on: boolean, type: MusicianType) {
  const defaults: SectionDefaults = { all: on ? 'lyrics' : 'all' }
  sectionDefaults.set(defaults)
  window.dispatchEvent(new SectionDefaultsEvent(type, defaults))
}

/** What each part of a song shows by default: the user's choice, or everything */
export const getSectionDefaults = (): SectionDefaults => sectionDefaults.get()

export const getCapoPreference = (): boolean => capo.get()
export const setCapoPreference = (value: boolean) => capo.set(!!value)

/** Whether the instrument pitch controls are on (a switch of what is played) */
export const getPitchControlsPreference = (): boolean => pitchControls.get()
export const setPitchControlsPreference = (value: boolean) => pitchControls.set(!!value)

/** How far up the device's instrument pitch moves the notes a lead sheet shows (none with the pitch controls off) */
export const getDevicePitchUp = (): number =>
  pitchControls.get() ? pitchSemitones(pitch.get()) : 0

/** The device's default instrument pitch */
export const getPitchPreference = (): PitchId => pitch.get()
export const setPitchPreference = (value: unknown) => pitch.set(normalizePitch(value))

/** The device's default tuning: the capo and tuning controls' default for a guitar */
export const getTuningPreference = (): Tuning => tuning.get()
export const setTuningPreference = (value: unknown) => tuning.set(normalizeTuning(value))

/** Whether a song is put back to its top once swiped away from: on unless the user turned it off */
export const getScrollToTopOnSwipe = (): boolean => scrollToTopOnSwipe.get()
export const setScrollToTopOnSwipe = (value: boolean) => scrollToTopOnSwipe.set(!!value)

/** How far ahead songs are drawn: 'auto', or a pinned level (0 to 2) */
export const getWindowSetting = (): 'auto' | 0 | 1 | 2 => windowSetting.get()
export const setWindowSetting = (value: 'auto' | 0 | 1 | 2) => windowSetting.set(value)

/** The level the tuning settled on for this device (0 to 2) */
export const getLearnedWindowLevel = (): number => learnedWindowLevel.get()
export const setLearnedWindowLevel = (level: number) => learnedWindowLevel.set(level)

/** Whether to keep the screen awake while a setlist is open: on unless the user turned it off */
export const getKeepAwakePreference = (): boolean => keepAwake.get()
export const setKeepAwakePreference = (value: boolean) => keepAwake.set(!!value)

/** Whether anonymous usage and error reports are sent (docs/OBSERVABILITY.md): on unless the user turned it off */
export const getTelemetryPreference = (): boolean => telemetry.get()
export const setTelemetryPreference = (value: boolean) => {
  telemetry.set(!!value)
  void mirrorReports(getTelemetryPreference())
}

export const getKeepAwakeMinutes = (): number => keepAwakeMinutes.get()
export function setKeepAwakeMinutes(minutes: number) {
  keepAwakeMinutes.set(isKeepAwakeLimit(minutes) ? minutes : DEFAULT_KEEP_AWAKE_MINUTES)
}

/** The limit in ms, or Infinity for none */
export function keepAwakeLimitMs(minutes = getKeepAwakeMinutes()): number {
  return minutes === 0 ? Number.POSITIVE_INFINITY : minutes * 60 * 1000
}

declare global {
  interface GlobalEventHandlersEventMap {
    [TelemetryPreferenceEvent.type]: TelemetryPreferenceEvent
    [KeepAwakeLimitEvent.type]: KeepAwakeLimitEvent
    [KeepAwakePreferenceEvent.type]: KeepAwakePreferenceEvent
    [NashvillePreferenceEvent.type]: NashvillePreferenceEvent
    [NashvilleMinorPreferenceEvent.type]: NashvilleMinorPreferenceEvent
    [AccidentalsPreferenceEvent.type]: AccidentalsPreferenceEvent
    [NoteNamesPreferenceEvent.type]: NoteNamesPreferenceEvent
    [RealBookPreferenceEvent.type]: RealBookPreferenceEvent
    [StructureViewerEvent.type]: StructureViewerEvent
    [StructureOpenEvent.type]: StructureOpenEvent
    [SectionDefaultsEvent.type]: SectionDefaultsEvent
    [CapoPreferenceEvent.type]: CapoPreferenceEvent
    [TuningPreferenceEvent.type]: TuningPreferenceEvent
    [PitchControlsEvent.type]: PitchControlsEvent
    [PitchPreferenceEvent.type]: PitchPreferenceEvent
  }
}

/** Whether the first-use setup (musician type, capo) has been answered, skipped or made unnecessary */
export const isSetupDone = (): boolean => setupDone.get()
export const markSetupDone = () => setupDone.set(true)

/** Whether a musician type has ever been stored, by the setup or in Preferences */
export function hasStoredMusicianType(): boolean {
  try {
    return localStorage.getItem(MUSICIAN_TYPE_KEY) !== null
  } catch {
    return false
  }
}
