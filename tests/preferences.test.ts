import { expect } from '@open-wc/testing'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

import * as preferencesModule from '../src/js/settings/preferences.ts'

type Preferences = typeof preferencesModule

const KEYS = [
  'use-nashville',
  'nashville-minor',
  'use-unicode-accidentals',
  'note-names',
  'musician_type',
  'section_defaults',
  'enable_capo',
  'enabled_capo',
  'tuning',
  'enable_pitch',
  'pitch',
  'setup-done',
  'keep_screen_awake',
  'scroll_to_top_on_swipe',
  'keep_awake_minutes',
  'show_shared_annotations',
  'show_my_annotations',
  'chord_tint',
  'font_ui',
  'font_lyrics',
  'font_chords',
]

const fresh = (): Promise<Preferences> => Promise.resolve(preferencesModule)

/** What a call sends on window, as `type` events */
function heard<T extends Event>(type: string, call: () => void): T[] {
  const events: T[] = []
  const listener = (event: Event) => events.push(event as T)
  window.addEventListener(type, listener)
  try {
    call()
  } finally {
    window.removeEventListener(type, listener)
  }
  return events
}

describe('preferences', () => {
  beforeEach(() => {
    for (const key of KEYS) localStorage.removeItem(key)
  })

  // What is stored is read once, the first time it is asked for: so this is the first test
  it('reads what is stored when first asked', async () => {
    localStorage.setItem('use-nashville', 'true')
    localStorage.setItem('use-unicode-accidentals', '1')
    localStorage.setItem('musician_type', 'drummer')
    localStorage.setItem('enabled_capo', '1')
    const preferences = await fresh()
    expect(preferences.getUseNashvilleNumbers()).to.equal(true)
    expect(preferences.getUseUnicodeAccidentals()).to.equal(true)
    // (the switches are what count: a stored type that they do not agree with is the type they make)
    expect(preferences.getMusicianType()).to.equal('guitarist')
    expect(preferences.getCapoPreference()).to.equal(true)
  })
  afterEach(() => {
    for (const key of KEYS) localStorage.removeItem(key)
  })

  describe('Nashville numbers and accidentals', () => {
    it('are kept, and said on window', async () => {
      const preferences = await fresh()
      const nashville = heard<InstanceType<Preferences['NashvillePreferenceEvent']>>(
        'preferences:nashville-changed',
        () => preferences.setUseNashvilleNumbers(true)
      )
      expect(nashville.map(event => event.enabled)).to.deep.equal([true])
      expect(localStorage.getItem('use-nashville')).to.equal('1')
      expect(preferences.getUseNashvilleNumbers()).to.equal(true)

      const accidentals = heard<InstanceType<Preferences['AccidentalsPreferenceEvent']>>(
        'preferences:accidentals-changed',
        () => preferences.setUseUnicodeAccidentals(true)
      )
      expect(accidentals.map(event => event.enabled)).to.deep.equal([true])
      expect(localStorage.getItem('use-unicode-accidentals')).to.equal('1')
      preferences.setUseUnicodeAccidentals(false)
      preferences.setUseNashvilleNumbers(false)
      expect(localStorage.getItem('use-nashville')).to.equal('0')
      expect(localStorage.getItem('use-unicode-accidentals')).to.equal('0')
    })
  })

  describe('where Nashville numbers count from in a minor key', () => {
    it('is the relative major unless the tonic is chosen, and said on window', async () => {
      const preferences = await fresh()
      expect(preferences.getNashvilleMinor()).to.equal('relative-major')
      const heardMinor = heard<InstanceType<Preferences['NashvilleMinorPreferenceEvent']>>(
        'preferences:nashville-minor-changed',
        () => preferences.setNashvilleMinor('tonic')
      )
      expect(heardMinor.map(event => event.minor)).to.deep.equal(['tonic'])
      expect(localStorage.getItem('nashville-minor')).to.equal('tonic')
      expect(preferences.getNashvilleMinor()).to.equal('tonic')
      localStorage.setItem('nashville-minor', 'nonsense')
      expect(preferences.getNashvilleMinor()).to.equal('relative-major')
    })
  })

  describe('how notes are named', () => {
    it('is by the scale unless plain names are chosen, and said on window', async () => {
      const preferences = await fresh()
      expect(preferences.getNoteNames()).to.equal('scale')
      const names = heard<InstanceType<Preferences['NoteNamesPreferenceEvent']>>(
        'preferences:note-names-changed',
        () => preferences.setNoteNames('plain')
      )
      expect(names.map(event => event.names)).to.deep.equal(['plain'])
      expect(localStorage.getItem('note-names')).to.equal('plain')
      expect(preferences.getNoteNames()).to.equal('plain')
      // (anything else is the scale's names)
      preferences.setNoteNames('nonsense' as never)
      expect(localStorage.getItem('note-names')).to.equal('scale')
      localStorage.setItem('note-names', 'nonsense')
      expect(preferences.getNoteNames()).to.equal('scale')
    })
  })

  describe('what the person plays', () => {
    it('sets the switches the type stands for, and says so', async () => {
      const preferences = await fresh()
      // [type chosen, what each part shows to start, whether the capo control is on, the type then]
      const expected: [string, string, boolean, string][] = [
        ['general', 'all', false, 'general'],
        ['singer', 'lyrics', false, 'singer'],
        ['guitarist', 'all', true, 'guitarist'],
        ['transposing', 'all', false, 'transposing'],
        ['drummer', 'lyrics', false, 'singer'],
        ['nonsense', 'all', false, 'general'],
      ]
      for (const [type, shown, capo, then] of expected) {
        const events = heard<InstanceType<Preferences['SectionDefaultsEvent']>>(
          'preferences:section-defaults-changed',
          () => preferences.setMusicianType(type)
        )
        expect(events[0].defaults, type).to.deep.equal({ all: shown })
        expect(events.at(-1)?.musicianType, type).to.equal(then)
        expect(JSON.parse(localStorage.getItem('section_defaults') ?? ''), type).to.deep.equal({
          all: shown,
        })
        expect(preferences.getCapoPreference(), type).to.equal(capo)
        expect(preferences.getLyricsOnlyPreference(), type).to.equal(shown === 'lyrics')
        expect(preferences.getPitchControlsPreference(), type).to.equal(then === 'transposing')
        expect(preferences.getMusicianType(), type).to.equal(then)
      }
    })

    it('leaves the switches as they are for Custom, to be set one by one', async () => {
      const preferences = await fresh()
      preferences.setMusicianType('guitarist')
      preferences.setMusicianType('custom')
      expect(preferences.getCapoPreference()).to.equal(true)
      expect(preferences.getMusicianType()).to.equal('custom')
      // (and it stays Custom, though the switches now make a type)
      preferences.setCapoPreference(false)
      expect(preferences.getMusicianType()).to.equal('custom')
      preferences.setLyricsOnlyPreference(true)
      expect(preferences.getLyricsOnlyPreference()).to.equal(true)
      expect(preferences.getMusicianType()).to.equal('custom')
    })

    it('is a mixture the types do not make, when the capo and the pitch controls are both on', async () => {
      const preferences = await fresh()
      preferences.setMusicianType('guitarist')
      preferences.setPitchControlsPreference(true)
      expect(preferences.getMusicianType()).to.equal('custom')
      preferences.setCapoPreference(false)
      expect(preferences.getMusicianType()).to.equal('transposing')
    })

    it('is what the switches make when they were changed since a type was chosen', async () => {
      const preferences = await fresh()
      preferences.setMusicianType('general')
      // (the capo control turned on, as it could be before there was one question)
      preferences.setCapoPreference(true)
      expect(preferences.getMusicianType()).to.equal('guitarist')
      // (a mixture no type makes)
      preferences.setLyricsOnlyPreference(true)
      expect(preferences.getMusicianType()).to.equal('custom')
    })

    it('reads a drummer, as an earlier version stored it, as a singer', async () => {
      const preferences = await fresh()
      localStorage.setItem('musician_type', 'drummer')
      localStorage.setItem('section_defaults', JSON.stringify({ all: 'lyrics' }))
      expect(preferences.getMusicianType()).to.equal('singer')
    })
  })

  describe('the capo', () => {
    it('is read from the older key too', async () => {
      localStorage.setItem('enable_capo', '1')
      expect((await fresh()).getCapoPreference()).to.equal(true)
    })

    it('is kept under both keys, and said on window', async () => {
      const preferences = await fresh()
      const events = heard<InstanceType<Preferences['CapoPreferenceEvent']>>(
        'preferences:capo-changed',
        () => preferences.setCapoPreference(true)
      )
      expect(events.map(event => event.enabled)).to.deep.equal([true])
      expect(localStorage.getItem('enable_capo')).to.equal('true')
      expect(localStorage.getItem('enabled_capo')).to.equal('true')
      expect(preferences.getCapoPreference()).to.equal(true)
      preferences.setCapoPreference(false)
      expect(localStorage.getItem('enable_capo')).to.equal('false')
    })
  })

  describe('the instrument pitch', () => {
    it('has controls that are off until turned on, said on window', async () => {
      const preferences = await fresh()
      expect(preferences.getPitchControlsPreference()).to.equal(false)
      const events = heard<InstanceType<Preferences['PitchControlsEvent']>>(
        'preferences:pitch-controls-changed',
        () => preferences.setPitchControlsPreference(true)
      )
      expect(events.map(event => event.enabled)).to.deep.equal([true])
      expect(localStorage.getItem('enable_pitch')).to.equal('true')
      expect(preferences.getPitchControlsPreference()).to.equal(true)
    })

    it('moves the notes of a lead sheet by the device’s pitch, and not at all with the controls off', async () => {
      const preferences = await fresh()
      expect(preferences.getDevicePitchUp()).to.equal(0)
      preferences.setPitchPreference('eb')
      expect(preferences.getDevicePitchUp()).to.equal(0)
      preferences.setPitchControlsPreference(true)
      expect(preferences.getDevicePitchUp()).to.equal(9)
      preferences.setPitchPreference('bb')
      expect(preferences.getDevicePitchUp()).to.equal(2)
    })

    it('is concert pitch until one is chosen, kept as its id, said on window', async () => {
      const preferences = await fresh()
      expect(preferences.getPitchPreference()).to.equal('concert')
      const events = heard<InstanceType<Preferences['PitchPreferenceEvent']>>(
        'preferences:pitch-changed',
        () => preferences.setPitchPreference('eb')
      )
      expect(events.map(event => event.pitch)).to.deep.equal(['eb'])
      expect(localStorage.getItem('pitch')).to.equal('eb')
      expect(preferences.getPitchPreference()).to.equal('eb')
      preferences.setPitchPreference('nonsense')
      expect(preferences.getPitchPreference()).to.equal('concert')
    })
  })

  describe('the guitar tuning', () => {
    it('is standard until one is chosen, kept as 0 to 5, and said on window', async () => {
      const preferences = await fresh()
      expect(preferences.getTuningPreference()).to.equal(0)
      const events = heard<InstanceType<Preferences['TuningPreferenceEvent']>>(
        'preferences:tuning-changed',
        () => preferences.setTuningPreference(1)
      )
      expect(events.map(event => event.tuning)).to.deep.equal([1])
      expect(localStorage.getItem('tuning')).to.equal('1')
      expect(preferences.getTuningPreference()).to.equal(1)
      preferences.setTuningPreference(5)
      expect(preferences.getTuningPreference()).to.equal(5)
      preferences.setTuningPreference(6)
      expect(preferences.getTuningPreference()).to.equal(0)
      localStorage.setItem('tuning', 'nonsense')
      expect(preferences.getTuningPreference()).to.equal(0)
    })
  })

  describe('the section defaults', () => {
    it('are what the user chose, or everything when nothing is stored', async () => {
      const preferences = await fresh()
      expect(preferences.getSectionDefaults()).to.deep.equal({ all: 'all' })
      localStorage.setItem('section_defaults', JSON.stringify({ all: 'lyrics', chorus: 'hide' }))
      expect(preferences.getSectionDefaults()).to.deep.equal({ all: 'lyrics', chorus: 'hide' })
    })

    it('are everything when what is stored cannot be read', async () => {
      const preferences = await fresh()
      localStorage.setItem('section_defaults', '{not json')
      expect(preferences.getSectionDefaults()).to.deep.equal({ all: 'all' })
      localStorage.setItem('section_defaults', '7')
      expect(preferences.getSectionDefaults()).to.deep.equal({ all: 'all' })
    })
  })

  describe('starting songs at the top', () => {
    it('is on unless turned off', async () => {
      const preferences = await fresh()
      expect(preferences.getScrollToTopOnSwipe()).to.equal(true)
      preferences.setScrollToTopOnSwipe(false)
      expect(localStorage.getItem('scroll_to_top_on_swipe')).to.equal('false')
      expect(preferences.getScrollToTopOnSwipe()).to.equal(false)
      preferences.setScrollToTopOnSwipe(true)
      expect(preferences.getScrollToTopOnSwipe()).to.equal(true)
    })
  })

  describe('how far ahead songs are drawn', () => {
    it('is automatic until a level is pinned, and a stored value that is not a level is automatic', async () => {
      const preferences = await fresh()
      expect(preferences.getWindowSetting()).to.equal('auto')
      preferences.setWindowSetting(2)
      expect(localStorage.getItem('setlist_window')).to.equal('2')
      expect(preferences.getWindowSetting()).to.equal(2)
      localStorage.setItem('setlist_window', '7')
      expect(preferences.getWindowSetting()).to.equal('auto')
      preferences.setWindowSetting('auto')
      expect(preferences.getWindowSetting()).to.equal('auto')
    })

    it('keeps the level the tuning settled on, the widest until it has narrowed', async () => {
      const preferences = await fresh()
      expect(preferences.getLearnedWindowLevel()).to.equal(2)
      preferences.setLearnedWindowLevel(0)
      expect(preferences.getLearnedWindowLevel()).to.equal(0)
      localStorage.setItem('setlist_window_learned', 'x')
      expect(preferences.getLearnedWindowLevel()).to.equal(2)
      localStorage.removeItem('setlist_window_learned')
    })
  })

  describe('keeping the screen awake', () => {
    it('is on unless turned off, and said on window when changed', async () => {
      const preferences = await fresh()
      expect(preferences.getKeepAwakePreference()).to.equal(true)
      const events = heard<InstanceType<Preferences['KeepAwakePreferenceEvent']>>(
        'preferences:keep-awake-changed',
        () => preferences.setKeepAwakePreference(false)
      )
      expect(events.map(event => event.enabled)).to.deep.equal([false])
      expect(preferences.getKeepAwakePreference()).to.equal(false)
    })

    it('has a limit of half an hour until one is chosen, and only takes the ones on offer', async () => {
      const preferences = await fresh()
      expect(preferences.getKeepAwakeMinutes()).to.equal(30)
      const events = heard<InstanceType<Preferences['KeepAwakeLimitEvent']>>(
        'preferences:keep-awake-limit-changed',
        () => {
          preferences.setKeepAwakeMinutes(60)
          preferences.setKeepAwakeMinutes(7)
        }
      )
      expect(events.map(event => event.minutes)).to.deep.equal([60, 30])
      preferences.setKeepAwakeMinutes(120)
      expect(preferences.getKeepAwakeMinutes()).to.equal(120)
      localStorage.setItem('keep_awake_minutes', '7')
      expect(preferences.getKeepAwakeMinutes()).to.equal(30)
    })

    it('turns the limit into milliseconds, or none', async () => {
      const preferences = await fresh()
      expect(preferences.keepAwakeLimitMs(15)).to.equal(15 * 60 * 1000)
      expect(preferences.keepAwakeLimitMs(0)).to.equal(Number.POSITIVE_INFINITY)
      expect(preferences.keepAwakeLimitMs()).to.equal(30 * 60 * 1000)
    })
  })

  describe('where storage is blocked', () => {
    const realGet = Storage.prototype.getItem
    const realSet = Storage.prototype.setItem
    afterEach(() => {
      Storage.prototype.getItem = realGet
      Storage.prototype.setItem = realSet
    })
    const block = () => {
      Storage.prototype.getItem = () => {
        throw new Error('blocked')
      }
      Storage.prototype.setItem = () => {
        throw new Error('blocked')
      }
    }

    it('keeps the awake preferences in memory, and falls back to the defaults', async () => {
      const preferences = await fresh()
      block()
      expect(preferences.getKeepAwakePreference()).to.equal(true)
      expect(preferences.getKeepAwakeMinutes()).to.equal(30)
      expect(() => preferences.setKeepAwakePreference(false)).to.not.throw()
      expect(() => preferences.setKeepAwakeMinutes(30)).to.not.throw()
    })

    it('has no pitch controls, and concert pitch, when it cannot ask', async () => {
      const preferences = await fresh()
      block()
      expect(preferences.getPitchControlsPreference()).to.equal(false)
      expect(preferences.getPitchPreference()).to.equal('concert')
    })

    it('has standard tuning when it cannot ask what it is', async () => {
      const preferences = await fresh()
      block()
      expect(preferences.getTuningPreference()).to.equal(0)
    })

    it('has no capo when it cannot ask whether it is on', async () => {
      const preferences = await fresh()
      block()
      expect(preferences.getCapoPreference()).to.equal(false)
    })

    it('has everything shown when it cannot ask what the sections show', async () => {
      const preferences = await fresh()
      block()
      expect(preferences.getSectionDefaults()).to.deep.equal({ all: 'all' })
    })

    it('copes with not being able to save the capo', async () => {
      const preferences = await fresh()
      block()
      preferences.setCapoPreference(true)
      expect(preferences.getCapoPreference()).to.equal(true)
      Storage.prototype.getItem = realGet
      Storage.prototype.setItem = realSet
      preferences.setCapoPreference(false)
      expect(preferences.getCapoPreference()).to.equal(false)
    })

    it('says the setup is done, as it cannot ask again, and that no type was chosen', async () => {
      const preferences = await fresh()
      block()
      expect(preferences.isSetupDone()).to.equal(true)
      expect(preferences.hasStoredMusicianType()).to.equal(false)
      expect(() => preferences.markSetupDone()).to.not.throw()
    })
  })

  describe('the first-use setup', () => {
    it('is done once marked, and a chosen musician type is seen', async () => {
      const preferences = await fresh()
      expect(preferences.isSetupDone()).to.equal(false)
      expect(preferences.hasStoredMusicianType()).to.equal(false)
      preferences.markSetupDone()
      preferences.setMusicianType('singer')
      expect(preferences.isSetupDone()).to.equal(true)
      expect(preferences.hasStoredMusicianType()).to.equal(true)
    })
  })
})

describe('the usage reports preference', () => {
  beforeEach(() => localStorage.removeItem('telemetry'))
  afterEach(() => localStorage.removeItem('telemetry'))

  it('is on until it is turned off', async () => {
    const { getTelemetryPreference, setTelemetryPreference } = await import(
      '../src/js/settings/preferences.ts'
    )
    expect(getTelemetryPreference()).to.equal(true)
    setTelemetryPreference(false)
    expect(getTelemetryPreference()).to.equal(false)
    expect(localStorage.getItem('telemetry')).to.equal('false')
    setTelemetryPreference(true)
    expect(getTelemetryPreference()).to.equal(true)
  })

  it('says when it changes, on the window', async () => {
    const { setTelemetryPreference, TelemetryPreferenceEvent } = await import(
      '../src/js/settings/preferences.ts'
    )
    const seen: boolean[] = []
    const listener = (event: Event) =>
      seen.push((event as InstanceType<typeof TelemetryPreferenceEvent>).enabled)
    window.addEventListener(TelemetryPreferenceEvent.type, listener)
    try {
      setTelemetryPreference(false)
      setTelemetryPreference(true)
    } finally {
      window.removeEventListener(TelemetryPreferenceEvent.type, listener)
    }
    expect(seen).to.deep.equal([false, true])
  })
})
