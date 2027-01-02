import type { PropertyValues } from 'lit'
import { html, LitElement } from 'lit'
import { changesKey } from '../js/chart/key-changes.ts'
import { t } from '../js/text.ts'
import './help-tooltip.ts'
import './app-modal.ts'
import './icon.ts'
import { DoubleClickToggleEvent, PadSetChoiceEvent, SongChangeEvent } from '../js/app/app-events.ts'
import { RouteChangeEvent } from '../js/app/app-router.ts'
import { loadMediaPlayerState, saveMediaPlayerState } from '../js/media/media-player-state.ts'
import {
  DEFAULT_DOUBLE_CLICK_BELOW_BPM,
  loadMediaSettings,
  type MediaSettings,
  saveMediaSettings,
  wantsDoubleClick,
} from '../js/media/media-settings.ts'
import { MetronomeController, normalizeTempoNote } from '../js/media/metronome-controller.ts'
import { PadAudioController } from '../js/media/pad-audio-controller.ts'
import {
  getActivePadSet,
  listPadSets,
  type PadSet,
  PadSetChangedEvent,
  PadSetListUpdatedEvent,
} from '../js/media/pad-set-service.ts'
import { isInModalDialog, isTypingInField } from '../js/utils/keyboard.ts'
import { pointerPosition, trackPointer } from '../js/utils/pointer-drag.ts'
import type { BarMenuChooseEvent, BarOption } from './bar-menu.ts'
import './player-menu.ts'
import { MediaSettingsChangeEvent } from './media-player-settings.ts'
import { mediaPlayerStyles } from './media-player-styles.ts'
import { edgeTabStyles } from './shared-styles.ts'
import { twoLinesStyles } from './two-lines-styles.ts'

/** What the list of a song's pads has for a value to change the default (no pad set has this id) */
const CHANGE_DEFAULT = 'change-the-default'

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext }

/**
 * MediaPlayer Component
 *
 * A media player for playing pad audio files that fade in/out smoothly.
 *
 * It is in the bottom right corner of the page (docs/ROUTING.md, "The media player"): a tab of three keys (expand, play and stop), and
 * the deck, which slides up from the bottom of the page behind them. The keys stay where they are, and are the deck's own while it is
 * open. The deck is always there, inert while it is away, so that it can slide.
 *
 * Properties:
 * @property {String} currentKey - The current song key (e.g., "C", "D", "E")
 * @property {Boolean} playing - Whether the player is currently playing
 *
 * @element media-player
 */
export class MediaPlayer extends LitElement {
  static override properties = {
    currentKey: { type: String, attribute: 'current-key' },
    _stereoSplitEnabled: { state: true },
    _fadingOut: { state: true },
    _fadingIn: { state: true },
    _showingVolumeSlider: { state: true },
    _padVolume: { state: true },
    _clickVolume: { state: true },
    _padsEnabled: { state: true }, // Global setting (from settings page)
    _metronomeGlobalEnabled: { state: true }, // Global setting (from settings page)
    _padsOn: { state: true }, // User toggled pads on/off
    _clickOn: { state: true }, // User toggled click on/off
    _collapsed: { state: true }, // Whether the player is collapsed
    _showingSettings: { state: true }, // Whether settings modal is open
    _settingsOpened: { state: true }, // Whether it has been: its settings are only made then
    // Current song metadata (from song-change event, updated on swipe)
    _currentSongId: { state: true },
    _currentSongTitle: { state: true },
    _currentBpm: { state: true },
    _currentTempoNote: { state: true },
    _currentTimeSignature: { state: true },
    _currentDoubleClick: { state: true }, // This user's choice for the song: true, false or undefined (by tempo)
    _currentChangesKey: { state: true }, // It changes key, so it has no pads (docs/KEY_CHANGES.md)
    _currentPadSetId: { state: true }, // This user's pad set for the song, if not the default
    // Active song metadata (loaded in player, only updated when play is pressed)
    _activeSongId: { state: true }, // The song ID currently loaded in media player
    _activeSongKey: { state: true }, // The song key currently loaded in media player
    _activeChangesKey: { state: true },
    _activeSongBpm: { state: true },
    _activeSongTempoNote: { state: true },
    _activeSongTimeSignature: { state: true },
    _activeDoubleClick: { state: true }, // Whether the click it was started with is doubled
    _activeSongTitle: { state: true },
    _maxPadVolume: { state: true }, // Global setting (from settings page): the top of the pads' knob, 0 to 1
    _emphasiseDownbeat: { state: true }, // Global setting (from settings page, and the deck's own key)
    _metronomeRunning: { state: true },
    _padLoadFailed: { state: true },
    _isPadLoading: { state: true },
    _activePadSet: { state: true },
    _padSets: { state: true },
  }

  declare currentKey: string | null
  declare _stereoSplitEnabled: boolean
  declare _fadingOut: boolean
  declare _fadingIn: boolean
  declare _showingVolumeSlider: boolean
  /** How loud the pads are, 0 to 1, and never more than _maxPadVolume */
  declare _padVolume: number
  declare _maxPadVolume: number
  declare _clickVolume: number
  declare _padsEnabled: boolean
  declare _metronomeGlobalEnabled: boolean
  declare _padsOn: boolean
  declare _clickOn: boolean
  declare _collapsed: boolean
  declare _showingSettings: boolean
  declare _settingsOpened: boolean
  declare _currentSongId: string | null | undefined
  declare _currentSongTitle: string | null | undefined
  declare _currentBpm: number | null | undefined
  declare _currentTempoNote: string | null | undefined
  declare _currentTimeSignature: string | null | undefined
  declare _currentDoubleClick: boolean | undefined
  declare _currentPadSetId: string | undefined
  declare _currentChangesKey: boolean
  declare _activeSongId: string | null | undefined
  declare _activeSongKey: string | null
  declare _activeChangesKey: boolean
  declare _activeSongBpm: number | null | undefined
  declare _activeSongTempoNote: string | null | undefined
  declare _activeSongTimeSignature: string | null | undefined
  declare _activeDoubleClick: boolean
  /** The choice that decided it, to decide again when the settings change */
  _activeDoubleClickChoice?: boolean
  /** The pad set the pads were last started or crossfaded with */
  _loadedPadSetId?: string
  /** How many times a song was started */
  #starts = 0
  /** How many times the song being viewed has changed */
  #songChanges = 0
  _autoDoubleClick = true
  _doubleClickBelowBpm = DEFAULT_DOUBLE_CLICK_BELOW_BPM
  declare _emphasiseDownbeat: boolean
  declare _activeSongTitle: string | null | undefined
  declare _metronomeRunning: boolean
  declare _padLoadFailed: boolean
  declare _isPadLoading: boolean
  declare _activePadSet: PadSet | null
  /** The pad sets there are to choose from for a song, once the deck has been open (null before) */
  declare _padSets: PadSet[] | null

  bpm: number
  tempoNote: string
  timeSignature: string
  _clickMerger?: ChannelMergerNode | null
  _clickSplitter?: ChannelSplitterNode | null
  _boundHandleKeydown?: (event: KeyboardEvent) => void
  _boundHandleRouteChange?: () => void
  _boundHandleSettingsChange?: (event: MediaSettingsChangeEvent) => void
  _boundHandleSongChange?: (event: SongChangeEvent) => void
  _boundListPadSets?: () => void
  _boundHandlePadSetChange?: (event?: PadSetChangedEvent) => void
  _activeVolumeControl: 'pad' | 'click' | null
  _sliderX: number
  _sliderY: number
  _audioContext: AudioContext | null
  _clickGain: GainNode | null
  _metronomeController: MetronomeController | null
  _padController: PadAudioController | null

  static override styles = [edgeTabStyles, twoLinesStyles, mediaPlayerStyles]

  constructor() {
    super()
    this.currentKey = ''
    this.bpm = 120
    this.tempoNote = '1/4' // Default to quarter notes
    this.timeSignature = '4/4'

    // Global feature toggles (from settings component)
    const globalSettings = loadMediaSettings()
    this._padsEnabled = globalSettings.padsEnabled
    this._metronomeGlobalEnabled = globalSettings.metronomeEnabled
    this._stereoSplitEnabled = globalSettings.stereoSplitEnabled
    this._autoDoubleClick = globalSettings.autoDoubleClick
    this._doubleClickBelowBpm = globalSettings.doubleClickBelowBpm
    this._emphasiseDownbeat = globalSettings.emphasiseDownbeat

    // What the player remembers of itself (independent of which song is active)
    const saved = loadMediaPlayerState()
    this._padsOn = saved.padsOn
    this._clickOn = saved.clickOn

    this._currentChangesKey = false
    // Active song state (what's currently loaded in the player)
    this._activeSongId = null
    this._activeSongKey = null
    this._activeChangesKey = false
    this._activeSongBpm = null
    this._activeSongTempoNote = null
    this._activeSongTimeSignature = null
    this._activeDoubleClick = false
    this._activeSongTitle = null
    this._activePadSet = getActivePadSet()
    this._padSets = null

    this._collapsed = saved.collapsed
    this._showingSettings = false
    this._settingsOpened = false

    // Volumes, 0 to 1
    this._maxPadVolume = globalSettings.maxPadVolume / 100
    this._padVolume = Math.min(saved.padVolume, this._maxPadVolume)
    this._clickVolume = saved.clickVolume
    this._showingVolumeSlider = false
    this._activeVolumeControl = null // 'pad' or 'click'
    this._sliderX = 0
    this._sliderY = 0

    // Controllers (initialized in connectedCallback)
    this._audioContext = null
    this._clickGain = null
    this._metronomeController = null
    this._padController = null

    // State mirrored from controllers
    this._metronomeRunning = false
    this._padLoadFailed = false
    this._isPadLoading = false
    this._fadingIn = false
    this._fadingOut = false
  }

  override connectedCallback() {
    super.connectedCallback()
    this._showIfEnabled(loadMediaSettings())
    this._initAudio()
    const keydown = this._handleKeydown.bind(this)
    const settingsChange = this._handleSettingsChange.bind(this)
    const songChange = this._handleSongChange.bind(this)
    const padSetChange = this._handlePadSetChange.bind(this)
    this._boundHandleKeydown = keydown
    this._boundHandleSettingsChange = settingsChange
    this._boundHandleSongChange = songChange
    this._boundHandlePadSetChange = padSetChange
    // Which page it is on decides whether it offers the song's speed
    this._boundHandleRouteChange = () => this.requestUpdate()
    document.addEventListener(RouteChangeEvent.type, this._boundHandleRouteChange)
    document.addEventListener('keydown', keydown)
    document.addEventListener(MediaSettingsChangeEvent.type, settingsChange)
    document.addEventListener(SongChangeEvent.type, songChange)
    window.addEventListener(PadSetChangedEvent.type, padSetChange)
    this._boundListPadSets = () => void this._listPadSets()
    window.addEventListener(PadSetListUpdatedEvent.type, this._boundListPadSets)
    // Loaded after the page showed its song (a reload straight onto one): catch up
    if (SongChangeEvent.latest) songChange(SongChangeEvent.latest)
  }

  override disconnectedCallback() {
    super.disconnectedCallback()

    // Cleanup controllers
    if (this._metronomeController) {
      this._metronomeController.cleanup()
    }
    if (this._padController) {
      this._padController.cleanup()
    }

    if (this._boundHandleKeydown) document.removeEventListener('keydown', this._boundHandleKeydown)
    if (this._boundHandleRouteChange) {
      document.removeEventListener(RouteChangeEvent.type, this._boundHandleRouteChange)
    }
    if (this._boundHandleSettingsChange) {
      document.removeEventListener(MediaSettingsChangeEvent.type, this._boundHandleSettingsChange)
    }
    if (this._boundHandleSongChange) {
      document.removeEventListener(SongChangeEvent.type, this._boundHandleSongChange)
    }
    if (this._boundListPadSets) {
      window.removeEventListener(PadSetListUpdatedEvent.type, this._boundListPadSets)
    }
    if (this._boundHandlePadSetChange) {
      window.removeEventListener(PadSetChangedEvent.type, this._boundHandlePadSetChange)
    }
  }

  /** The whole player is hidden while it's turned off in the settings */
  _showIfEnabled(settings: Partial<MediaSettings>): void {
    this.style.display = settings.mediaPlayerEnabled === false ? 'none' : ''
  }

  _handleSettingsChange(event: MediaSettingsChangeEvent): void {
    const settings = event.settings
    this._showIfEnabled(settings)

    this._padsEnabled = settings.padsEnabled !== false
    this._metronomeGlobalEnabled = settings.metronomeEnabled !== false
    this._stereoSplitEnabled = settings.stereoSplitEnabled === true
    this._autoDoubleClick = settings.autoDoubleClick
    this._doubleClickBelowBpm = settings.doubleClickBelowBpm
    this._emphasiseDownbeat = settings.emphasiseDownbeat
    this._metronomeController?.setEmphasiseDownbeat(this._emphasiseDownbeat)
    this._maxPadVolume = settings.maxPadVolume / 100
    // Pads louder than the most they can now be come down to it. (They stay there if it goes up again: a setting never makes them louder)
    if (this._padVolume > this._maxPadVolume) this._setPadVolume(this._maxPadVolume)
    // A click that is running changes with the tempo threshold, or without the automatic doubling
    if (
      this._metronomeRunning &&
      this._activeDoubleClick !==
        this._doubleClickFor(this._activeSongBpm, this._activeDoubleClickChoice)
    ) {
      // (the song that plays: the one being viewed may be another, or none)
      this._activeDoubleClick = this._doubleClickFor(
        this._activeSongBpm,
        this._activeDoubleClickChoice
      )
      this._stopMetronome()
      this._startMetronome()
    }

    // If only one feature is enabled, ensure it's always "on"
    const bothEnabled = this._padsEnabled && this._metronomeGlobalEnabled
    if (!bothEnabled) {
      if (this._padsEnabled) {
        this._padsOn = true
      }
      if (this._metronomeGlobalEnabled) {
        this._clickOn = true
      }
    }

    // Stop the click if it was just turned off in the settings
    if (!this._metronomeGlobalEnabled && this._metronomeRunning) {
      this._stopMetronome()
    }

    // Update audio routing
    this._updateStereoMode()

    this.requestUpdate()
  }

  async _handleSongChange(event: SongChangeEvent): Promise<void> {
    const song = event.song
    const change = ++this.#songChanges

    // Update current song metadata (stored but not activated until play is pressed)
    this._currentSongId = song?.songId || null
    this._currentSongTitle = song?.title || null
    this._currentDoubleClick = event.mediaPrefs.doubleClick
    this._currentPadSetId = event.mediaPrefs.padSetId
    this._currentChangesKey = changesKey(song?.parsed)
    if (song?.metadata?.key) {
      this.currentKey = song.metadata.key
    } else {
      this.currentKey = null
    }
    // Store current song's tempo/time signature metadata
    // (currentBPM is the one a tempo change sets at once; metadata.tempo only follows a re-render)
    if (song && (song.currentBPM !== undefined || (song.metadata && 'tempo' in song.metadata))) {
      const tempo = song.currentBPM ?? song.metadata?.tempo
      this._currentBpm = tempo ? Number(tempo) : null
    }
    if (song?.metadata && 'tempoNote' in song.metadata) {
      this._currentTempoNote = song.metadata.tempoNote || '1/4'
    }
    if (song?.metadata && 'timeSignature' in song.metadata) {
      this._currentTimeSignature = song.metadata.timeSignature || null
    }

    // The pad set is the song's own, if it has one
    await this._updatePadSetForSong()
    // (moved on to another song meanwhile: refreshing this one would start that one)
    if (change !== this.#songChanges) return

    // If we're already playing this song and pads/click are active, refresh playback immediately
    const isActiveSong = this._activeSongId && song?.songId && this._activeSongId === song.songId
    const padsPlaying = this._padsOn && this._activeSongKey && this._padController?.isPlaying
    const clickRunning = this._clickOn && this._metronomeRunning

    // (a song started with no tempo had no click to run: given one, it has)
    const clickWaiting = this._clickOn && !this._activeSongBpm && this._currentBpm

    if (isActiveSong && (padsPlaying || clickRunning || clickWaiting)) {
      this._startSong().catch(error => {
        console.error('[MediaPlayer] Failed to restart song after metadata change:', error)
      })
    }
  }

  /**
   * The pad set for the song being viewed: this user's own choice for it if that is still
   * there (a Drive pad set may not be on this device), else the one chosen for the device
   * (null if there is none: pads are off until a pad set has been uploaded)
   */
  async _updatePadSetForSong(): Promise<void> {
    let padSet = getActivePadSet()
    const ownId = this._currentPadSetId
    if (ownId && ownId !== padSet?.id) {
      const own = (await listPadSets()).find(set => set.id === ownId)
      if (ownId !== this._currentPadSetId) return
      if (own) padSet = own
    }
    this._activePadSet = padSet
  }

  /** The pad sets to choose from: only looked for once they can be seen */
  async _listPadSets(): Promise<void> {
    if (this._collapsed || !this._padsEnabled) return
    this._padSets = await listPadSets()
  }

  async _handlePadSetChange(_event?: PadSetChangedEvent): Promise<void> {
    await this._updatePadSetForSong()
    this._padLoadFailed = false

    if (!this._padsOn) {
      this._updateAudioSource().catch(error => {
        console.error('[MediaPlayer] Failed to update pad source after pad-set change:', error)
      })
    }
  }

  /** True from starting a song until it is stopped, and while anything sounds (shown as the `active` attribute) */
  get isActive(): boolean {
    return Boolean(this._activeSongId || this._isPlaying())
  }

  override updated(changedProperties: PropertyValues<this>): void {
    super.updated(changedProperties)
    this.toggleAttribute('active', this.isActive)
    if (changedProperties.has('_collapsed') || changedProperties.has('_padsEnabled'))
      void this._listPadSets()

    // Handle key changes - just update the source, don't auto-switch
    if (changedProperties.has('currentKey') && this.currentKey && !this._padsOn) {
      // Update the source without playing (pre-load for quick start)
      this._updateAudioSource().catch(error => {
        console.error('[MediaPlayer] Failed to preload pad source:', error)
      })
    }

    // Handle stereo split changes
    if (changedProperties.has('_stereoSplitEnabled')) {
      this._updateStereoMode()
    }
  }

  _initAudio(): void {
    if (!this._audioContext) {
      // Initialize Web Audio API context
      const AudioContextClass = window.AudioContext || (window as AudioWindow).webkitAudioContext
      if (!AudioContextClass) throw new Error('Web Audio is not available on this device')
      const audioContext = new AudioContextClass()
      this._audioContext = audioContext

      // Create click gain node for metronome
      const clickGain = audioContext.createGain()
      this._clickGain = clickGain
      clickGain.gain.value = this._clickVolume

      // Initialize controllers
      this._metronomeController = new MetronomeController(audioContext, clickGain)
      this._padController = new PadAudioController(audioContext, { fadeDuration: 5000 })

      // Set initial volumes
      this._padController.setVolume(this._padVolume)
      this._metronomeController.setVolume(this._clickVolume)

      // Set stereo mode
      this._updateStereoMode()

      // Load pad if we have a key
      if (this.currentKey && !this._currentChangesKey) {
        this._padController.loadPad(this.currentKey, this._activePadSet).catch(error => {
          console.error('[MediaPlayer] Failed to load pad during init:', error)
        })
      }
    }
  }

  async _updateAudioSource(): Promise<boolean> {
    if (!this.currentKey || this._currentChangesKey) return false

    // Ensure audio is initialized
    this._initAudio()

    if (!this._padController) {
      console.warn('[MediaPlayer] Cannot load pad: controller not initialized')
      return false
    }

    // Load pad using controller
    const loaded = await this._padController.loadPad(this.currentKey, this._activePadSet)
    this._padLoadFailed = !loaded
    this._isPadLoading = this._padController.isLoading
    return loaded
  }

  _handleKeydown(event: KeyboardEvent): void {
    // Hidden (off a setlist with nothing playing, or turned off), the player has no
    // claim on the keys: Space belongs to the button or switch that has focus
    if (this.getClientRects().length === 0) return
    // A modal handles its own keys: Esc closes it, Space presses its buttons
    if (isInModalDialog(event)) return
    // Space toggles: it starts the song being viewed, and stops it while it plays.
    // Off a setlist there is no song being viewed, so it only stops
    if (event.code === 'Space' && !isTypingInField(event)) {
      event.preventDefault()
      if (this._isOffSetlist()) {
        if (this._isPlaying()) void this._stop()
      } else if (this._isCurrentSongActive() && this._isPlaying()) {
        void this._stop()
      } else {
        void this._startSong()
      }
    }
    // (Escape does not stop it: it leaves edit mode and closes menus, and what plays goes on)
  }

  /** Whether the page is something other than a setlist (the app says which in body[data-view]) */
  _isOffSetlist(): boolean {
    const view = document.body.dataset.view
    return view !== undefined && view !== 'setlist'
  }

  /** Whether anything is sounding: the pads, or the click */
  _isPlaying(): boolean {
    return Boolean(this._padController?.isPlaying || this._metronomeRunning)
  }

  async _stop(): Promise<void> {
    const starts = this.#starts
    // Check what's actually playing (panic button semantics: treat existing audio as playing)
    const padsAvailable = !!this._padController
    const clickPlaying = this._metronomeRunning

    // Stop click immediately if playing (but don't change toggle state)
    // This also resets the beat counter so it starts fresh next time
    if (clickPlaying) {
      this._stopMetronome()
    }

    // Fade out pads if we currently have audio wired up
    if (padsAvailable) {
      await this._fadeOut()
    }

    // (a song started while the pads faded out is playing now, and stays the active one)
    if (starts !== this.#starts) return

    // Clear active song properties so play button is no longer disabled
    this._activeSongId = null
    this._activeSongKey = null
    this._activeChangesKey = false
    this._activeSongBpm = null
    this._activeSongTempoNote = null
    this._activeSongTimeSignature = null
    this._activeSongTitle = null
    this._padLoadFailed = false

    // Force UI update
    this.requestUpdate()
  }

  _updateStereoMode(): void {
    if (!this._padController) return

    if (this._stereoSplitEnabled) {
      this._padController.setStereoMode('left')
    } else {
      this._padController.setStereoMode('both')
    }

    // Click routing - handled manually since it's simpler
    this._updateClickRouting()
  }

  _updateClickRouting(): void {
    if (!this._audioContext || !this._clickGain) return

    this._clickGain.disconnect()

    if (this._stereoSplitEnabled) {
      // Route click to right channel only
      const splitter = this._audioContext.createChannelSplitter(2)
      const merger = this._audioContext.createChannelMerger(2)

      this._clickGain.connect(splitter)
      splitter.connect(merger, 0, 1) // Left input to right output
      merger.connect(this._audioContext.destination)

      // Store for cleanup
      this._clickMerger = merger
      this._clickSplitter = splitter
    } else {
      // Normal stereo routing
      this._clickGain.connect(this._audioContext.destination)
      this._clickMerger = null
      this._clickSplitter = null
    }
  }

  /** Whether the click is doubled for a song with this tempo and this user's choice */
  _doubleClickFor(bpm: number | null | undefined, choice: boolean | undefined): boolean {
    return wantsDoubleClick(
      { autoDoubleClick: this._autoDoubleClick, doubleClickBelowBpm: this._doubleClickBelowBpm },
      bpm,
      choice
    )
  }

  /** Double or normal speed for the song being viewed: remembered for this user, by the page */
  _toggleDoubleClick(): void {
    const doubled = this._doubleClickFor(this._currentBpm, this._currentDoubleClick)
    const byTempo = this._doubleClickFor(this._currentBpm, undefined)
    // The song only keeps a choice that differs from what its tempo gives
    document.dispatchEvent(new DoubleClickToggleEvent(!doubled === byTempo ? undefined : !doubled))
  }

  /** The downbeat louder or not: the preference itself, for every song, so the settings page says the same */
  _toggleDownbeat(): void {
    const settings = { ...loadMediaSettings(), emphasiseDownbeat: !this._emphasiseDownbeat }
    saveMediaSettings(settings)
    // (heard on the document by this player, and by the settings if they are on the page)
    this.dispatchEvent(new MediaSettingsChangeEvent(settings))
  }

  _startMetronome(): void {
    // A song with no tempo has no click: there is no beat to keep
    const bpmValue = this._activeSongBpm ?? this._currentBpm
    if (!bpmValue) {
      this._stopMetronome()
      return
    }
    const timeSignature =
      this._activeSongTimeSignature ?? this._currentTimeSignature ?? this.timeSignature
    const tempoNote = normalizeTempoNote(
      this._activeSongTempoNote ?? this._currentTempoNote ?? this.tempoNote
    )

    // Ensure audio is initialized
    this._initAudio()

    if (!this._metronomeController) {
      console.warn('[MediaPlayer] Cannot start metronome: controller not initialized')
      return
    }

    // Start the metronome using controller
    const started = this._metronomeController.start(bpmValue, timeSignature, tempoNote, {
      doubleClick: this._activeDoubleClick,
      emphasiseDownbeat: this._emphasiseDownbeat,
    })
    this._metronomeRunning = started
    this.requestUpdate()
  }

  _stopMetronome(): void {
    if (!this._metronomeController) {
      return
    }

    this._metronomeController.stop()
    this._metronomeRunning = false
    this.requestUpdate()
  }

  async _startSong(): Promise<void> {
    if (!this.currentKey) {
      console.warn('[MediaPlayer] No key set, cannot start song')
      return
    }

    // Check if this song is already the active one
    if (this._isCurrentSongActive()) {
      return
    }

    this.#starts++
    // Store old active song values to check if we need to change
    const oldActiveKey = this._activeSongKey
    const oldActiveBpm = this._activeSongBpm
    const oldPadSetId = this._loadedPadSetId
    const doubleClick = this._doubleClickFor(this._currentBpm, this._currentDoubleClick)

    // A different key, or this song's own pad set, is a different pad to play
    const needsKeyChange =
      oldActiveKey &&
      (oldActiveKey !== this.currentKey || (oldPadSetId && oldPadSetId !== this._activePadSet?.id))
    const needsTempoChange =
      oldActiveBpm &&
      (this._activeSongBpm !== this._currentBpm ||
        this._activeDoubleClick !== doubleClick ||
        this._activeSongTempoNote !== this._currentTempoNote ||
        this._activeSongTimeSignature !== this._currentTimeSignature)

    const wasPlayingPads = this._padsOn && oldActiveKey && this._padController?.isPlaying
    const wasPlayingClick = this._clickOn && oldActiveBpm && this._metronomeRunning

    // Reset pad failure state for the new active selection
    this._padLoadFailed = false

    // Set this as the active song BEFORE starting pads/click
    // This ensures the metronome has access to the tempo/time signature
    this._activeSongId = this._currentSongId
    this._activeSongKey = this.currentKey
    this._activeChangesKey = this._currentChangesKey
    this._activeSongBpm = this._currentBpm
    this._activeSongTempoNote = this._currentTempoNote
    this._activeSongTimeSignature = this._currentTimeSignature
    this._activeDoubleClick = doubleClick
    this._activeDoubleClickChoice = this._currentDoubleClick
    this._loadedPadSetId = this._activePadSet?.id
    this._activeSongTitle = this._currentSongTitle

    // Handle click immediately so metronome isn't blocked by pad loading
    if (needsTempoChange && this._clickOn && wasPlayingClick) {
      this._stopMetronome()
      this._startMetronome()
    } else if (this._clickOn && !wasPlayingClick) {
      this._startMetronome()
    }

    // A song that changes key has no pads: those of the song before go out, if they are not on their way already
    if (this._activeChangesKey) {
      if (!this._fadingOut) await this._fadeOut()
      return
    }

    // If we're currently fading out, cancel it and fade back in
    if (this._fadingOut) {
      this._fadingOut = false

      // Restart pads if they're toggled on: the pad that is going out, where it is this song's too (it can be of a song before the last one)
      const goingOut = this._padController
      if (
        this._padsOn &&
        (goingOut?.currentKey !== this.currentKey ||
          goingOut?.padSet?.id !== this._activePadSet?.id)
      ) {
        await this._crossfadeToNewSong()
      } else if (this._padsOn) {
        // Fade in (controller will handle playback)
        await this._fadeIn()
      }

      // Click will be started below in the normal flow if needed
    } else if (needsKeyChange && this._padsOn && wasPlayingPads) {
      // Handle pads: crossfade if key changed and pads toggle is on
      await this._crossfadeToNewSong()
    } else if (this._padsOn && !wasPlayingPads) {
      // Pads toggle is on but not playing yet, start them
      const hasSource = await this._updateAudioSource() // Set the audio source before playing
      if (hasSource) {
        await this._fadeIn()
      }
    } else if (this._padsOn && wasPlayingPads && !needsKeyChange) {
      // Pads already playing in the same key - do nothing
    } else if (!this._padsOn) {
      // Pads toggle is off, just update the audio source (preload for later)
      this._updateAudioSource().catch(error => {
        console.error('[MediaPlayer] Failed to preload pad source while pads off:', error)
      })
    }

    // Active song properties already set at the beginning of this method
  }

  _togglePads(): void {
    this._padsOn = !this._padsOn

    saveMediaPlayerState('padsOn', this._padsOn)

    // If a song is active, immediately start/stop pads
    if (this._activeSongKey) {
      if (this._padsOn) {
        // Turn pads on - fade in (the song plays on, if it was being stopped)
        this.#starts++
        void this._fadeIn()
      } else {
        // Turn pads off - fade out
        void this._fadeOut()
      }
    }
    // Song is still "playing" - toggles just control outputs
  }

  _toggleClick(): void {
    this._clickOn = !this._clickOn

    saveMediaPlayerState('clickOn', this._clickOn)

    // If a song is active, immediately start/stop click
    if (this._activeSongBpm) {
      if (this._clickOn) {
        // Turn click on - start metronome
        this._startMetronome()
      } else {
        // Turn click off - stop metronome
        this._stopMetronome()
      }
    }
  }

  _toggleCollapse(): void {
    this._collapsed = !this._collapsed

    saveMediaPlayerState('collapsed', this._collapsed)
  }

  _toggleSettings(): void {
    this._showingSettings = !this._showingSettings
    this._settingsOpened = true
  }

  _closeSettings(event: Event): void {
    // Only our own modal's close, not one bubbling from inside it
    if (event.target === event.currentTarget) this._showingSettings = false
  }

  _isCurrentSongActive(): boolean {
    return (
      this._activeSongKey === this.currentKey &&
      this._activeChangesKey === this._currentChangesKey &&
      this._activeSongBpm === this._currentBpm &&
      this._activeSongTempoNote === this._currentTempoNote &&
      this._activeSongTimeSignature === this._currentTimeSignature &&
      this._activeDoubleClick ===
        this._doubleClickFor(this._currentBpm, this._currentDoubleClick) &&
      // A song with a pad set of its own is not the one playing, even in the same key
      (this._loadedPadSetId === undefined || this._loadedPadSetId === this._activePadSet?.id)
    )
  }

  async _crossfadeToNewSong(): Promise<void> {
    if (!this._padController || !this.currentKey) {
      console.warn('[MediaPlayer] Cannot crossfade: controller not initialized')
      return
    }

    await this._padController.crossfadeTo(this.currentKey, this._activePadSet)
    this._padLoadFailed = this._padController.loadFailed
    this._padsOn = !this._padLoadFailed
  }

  async _togglePlay(): Promise<void> {
    if (!this.currentKey) {
      console.warn('[MediaPlayer] No key set, cannot play')
      return
    }

    // If currently fading, interrupt and switch direction
    if (this._fadingIn || this._fadingOut) {
      const wasFadingIn = this._fadingIn
      const wasFadingOut = this._fadingOut

      // Clear the current fade interval
      // Reset fading states
      this._fadingIn = false
      this._fadingOut = false

      // Do the opposite of what we were doing
      if (wasFadingOut) {
        await this._fadeIn()
      } else if (wasFadingIn) {
        await this._fadeOut()
      }
      return
    }

    if (this._padsOn) {
      await this._fadeOut()
    } else {
      await this._fadeIn()
    }
  }

  async _fadeIn(): Promise<void> {
    if (!this._padController) {
      console.error('[MediaPlayer] Cannot fade in: controller not initialized')
      return
    }

    // (the pads are switched on, for the songs that have them: this one has none)
    this._padsOn = true
    if (this._activeChangesKey) return
    this._fadingIn = true
    try {
      await this._padController.play()
      // (a browser may refuse to start it: the display says so, and not that it plays)
      if (this._padController.loadFailed) this._padLoadFailed = true
    } catch (error) {
      console.error('[MediaPlayer] Could not start the pad:', error)
      this._padLoadFailed = true
    } finally {
      this._fadingIn = false
    }
  }

  async _fadeOut(): Promise<void> {
    if (!this._padController) return

    this._fadingOut = true
    await this._padController.stop()
    this._fadingOut = false
  }

  _startVolumeControl(e: MouseEvent | TouchEvent, type: 'pad' | 'click'): void {
    e.preventDefault()
    e.stopPropagation()

    // Position the slider near the touch point
    const { clientX, clientY } = pointerPosition(e)
    this._sliderX = clientX
    this._sliderY = clientY
    this._activeVolumeControl = type
    this._showingVolumeSlider = true

    trackPointer(
      move => this._handleVolumeMove(move),
      () => {
        this._showingVolumeSlider = false
        this._activeVolumeControl = null
      }
    )
  }

  _setPadVolume(volume: number): void {
    this._padVolume = Math.max(0, Math.min(this._maxPadVolume, volume))
    this._padController?.setVolume(this._padVolume)
    saveMediaPlayerState('padVolume', this._padVolume)
  }

  _handleVolumeMove(e: MouseEvent | TouchEvent): void {
    if (!this._activeVolumeControl) return

    e.preventDefault()

    // Move up from where the touch was last, and the volume follows (200px = full range)
    const { clientY } = pointerPosition(e)
    const change = (this._sliderY - clientY) / 200
    this._sliderY = clientY

    if (this._activeVolumeControl === 'pad') {
      this._setPadVolume(this._padVolume + change * this._maxPadVolume)
    } else {
      this._clickVolume = Math.max(0, Math.min(1, this._clickVolume + change))
      this._metronomeController?.setVolume(this._clickVolume)
      saveMediaPlayerState('clickVolume', this._clickVolume)
    }
  }

  /** One of the volume knobs, turned from 0 to 1 (its top): drag it up and down to turn it. The ring round it is lit as far as it is turned */
  _renderKnob(type: 'pad' | 'click', volume: number) {
    return html`
      <div
        class="volume-knob ${this._activeVolumeControl === type ? 'dragging' : ''}"
        style="--volume: ${volume}"
        @mousedown=${(e: MouseEvent) => this._startVolumeControl(e, type)}
        @touchstart=${(e: TouchEvent) => this._startVolumeControl(e, type)}
        title=${t(type === 'pad' ? 'player-volume-pad' : 'player-volume-click')}
      >
        <div class="volume-indicator"></div>
        <div class="volume-value">${Math.round(volume * 11)}</div>
      </div>
    `
  }

  /** One of the on/off keys, with its light */
  _renderToggle(on: boolean, title: string, toggle: () => void) {
    return html`
      <button class="key led-button" aria-pressed=${on ? 'true' : 'false'} @click=${toggle} title=${title}>
        <span class="led-light"></span>
        <span class="led-caption" aria-hidden="true">${on ? t('player-on') : t('player-off')}</span>
      </button>
    `
  }

  /** The keys in the corner of the page, there whether the deck is open or not: open or close it, play, stop */
  _renderTab() {
    const label = t(this._collapsed ? 'player-expand' : 'player-collapse')
    // (the key is held down, and lit, while the song in view is the one that plays: there is nothing to press it for)
    const held = this._isPlaying() && this._isCurrentSongActive()
    return html`
      <div class="edge-tab tab" role="group" aria-label=${t('menu-media-player')}>
        <button class="tab-button expand ${this._collapsed ? '' : 'key'}" @click=${this._toggleCollapse} aria-label=${label} title=${label}>
          <app-icon name=${this._collapsed ? 'chevron-up' : 'chevron-down'} size="22"></app-icon>
        </button>
        <button
          class="tab-button key play ${held ? 'held' : ''}"
          @click=${this._startSong}
          aria-label=${t('player-start')}
          title=${t('player-start-space')}
          ?disabled=${!this.currentKey || this._isCurrentSongActive()}
        >
          <app-icon name="play" size="26"></app-icon>
        </button>
        <button
          class="tab-button key stop"
          @click=${this._stop}
          aria-label=${t('player-stop')}
          title=${t('player-stop')}
          ?disabled=${!this.isActive}
        >
          <app-icon name="stop" size="24"></app-icon>
        </button>
      </div>
    `
  }

  /** A song in the display: its title, key, tempo and time */
  _renderDisplaySong(
    title: string | null | undefined,
    key: unknown,
    bpm: number | null | undefined,
    time: string | null | undefined,
    keyClass = ''
  ) {
    return html`
      <div class="led-title">${title || '-'}</div>
      <div class="led-value ${keyClass}">${key || '-'}</div>
      <div class="led-value">${bpm || '-'}</div>
      <div class="led-value">${time || '-'}</div>
    `
  }

  /** The display: what is playing, and what is next (the song being viewed) */
  _renderDisplay() {
    const isDownloading = this._isPadLoading
    const statusText = isDownloading
      ? t('player-status-download')
      : this._isPlaying()
        ? t('player-status-playing')
        : t('player-status-stopped')

    // Next shows the song being viewed, when nothing is active or it isn't the active one
    const viewingDifferentSong =
      this._currentSongId && this._activeSongId && this._currentSongId !== this._activeSongId
    const showNext = this._currentSongId && (!this._activeSongId || viewingDifferentSong)

    const showPadError = this._padLoadFailed && !!this._activeSongKey
    // (said of the next song too, before it is started; nobody waits for pads that are off, or have no set)
    const wantsPads = this._padsEnabled && this._padsOn && this._activePadSet
    const noPads = (key: string | null) =>
      html`<help-tooltip message=${t('pad-none-key-change')}>${key}!</help-tooltip>`
    const activeHasNone = wantsPads && this._activeChangesKey
    const nextHasNone = wantsPads && this._currentChangesKey
    const activeKey = showPadError
      ? html`
          <help-tooltip
            message=${this._activePadSet ? t('pad-error-load') : t('pad-error-none')}
          >
            ${this._activeSongKey}!
          </help-tooltip>
        `
      : activeHasNone
        ? noPads(this._activeSongKey)
        : this._activeSongKey

    return html`
      <div class="led-display">
        <div class="led-label led-status ${isDownloading ? 'status-downloading' : ''}">${statusText}</div>
        <div class="led-label">${t('player-key')}</div>
        <div class="led-label">${t('player-bpm')}</div>
        <div class="led-label">${t('player-time')}</div>
        ${this._renderDisplaySong(
          this._activeSongTitle,
          activeKey,
          this._activeSongBpm,
          this._activeSongTimeSignature,
          showPadError ? 'pad-error' : activeHasNone ? 'pad-none' : ''
        )}
        <div class="led-label led-next">${t('player-next')}</div>
        ${
          showNext
            ? this._renderDisplaySong(
                this._currentSongTitle,
                nextHasNone ? noPads(this.currentKey) : this.currentKey,
                this._currentBpm,
                this._currentTimeSignature,
                nextHasNone ? 'pad-none' : ''
              )
            : this._renderDisplaySong(null, null, null, null)
        }
      </div>
    `
  }

  /** The click's controls: its volume, on and off, the downbeat's emphasis, and the song's double-speed click */
  _renderClickChannel() {
    const doubleClick = this._doubleClickFor(this._currentBpm, this._currentDoubleClick)
    // The key is always there with the click, so the player keeps its shape; it works on a
    // setlist, where there is a song to be viewed
    const canToggleSpeed = Boolean(this._currentSongId) && !this._isOffSetlist()
    return html`
      <div class="channel click" role="group" aria-label=${t('player-knob-click')}>
        <div class="channel-label" aria-hidden="true">${t('player-knob-click')}</div>
        ${this._renderKnob('click', this._clickVolume)}
        ${this._renderToggle(this._clickOn, t('player-toggle-click'), this._toggleClick)}
        <button
          class="key led-button downbeat-button"
          @click=${this._toggleDownbeat}
          aria-pressed=${this._emphasiseDownbeat ? 'true' : 'false'}
          aria-label=${t('mps-downbeat')}
          title=${t('mps-downbeat')}
        >
          <span class="led-light"></span>
          <span class="led-caption" aria-hidden="true">${t('player-downbeat')}</span>
        </button>
        <button
          class="key led-button speed-button"
          @click=${this._toggleDoubleClick}
          aria-pressed=${doubleClick ? 'true' : 'false'}
          aria-label=${t('player-double-click')}
          title=${t('player-double-click')}
          ?disabled=${!canToggleSpeed}
        >
          <span class="led-light"></span>
          <span class="led-caption" aria-hidden="true">2×</span>
        </button>
      </div>
    `
  }

  /** The pads' controls: their volume, on and off */
  _renderPadsChannel() {
    return html`
      <div class="channel pads" role="group" aria-label=${t('player-knob-pads')}>
        <div class="channel-label" aria-hidden="true">${t('player-knob-pads')}</div>
        ${this._renderKnob('pad', this._padVolume / this._maxPadVolume)}
        ${this._renderToggle(this._padsOn, t('player-toggle-pads'), this._togglePads)}
      </div>
    `
  }

  /**
   * The pads for the song being viewed, if not the default: remembered for this person, by the page. It is there for every song, with
   * nothing else to choose too: somebody looks for it, and the way to the default (and to upload a set) is in its list. A set chosen
   * that is no longer on the device is there, so it can be seen and undone
   */
  _renderSongPads() {
    if (!this._currentSongId || this._isOffSetlist()) return ''
    if (this._currentChangesKey)
      return html`<div class="song-pads two-lines">
        <span class="small">${t('player-song-pads-none')}</span>
        <span class="line">${t('player-song-pads-key-change')}</span>
      </div>`
    const usual = getActivePadSet()
    const sets = [...(this._padSets ?? [])]
    // (the default is there before the sets have been looked for)
    if (usual && !sets.some(({ id }) => id === usual.id)) sets.unshift(usual)
    // The default is one of the sets, and is there once: to choose it is to have no choice of the song's own
    const own = this._currentPadSetId === usual?.id ? '' : (this._currentPadSetId ?? '')
    const hint = t('player-song-pads-default')
    const options: BarOption[] = sets.map(({ id, name }) =>
      id === usual?.id ? { value: '', label: name, hint } : { value: id, label: name }
    )
    if (!usual) options.unshift({ value: '', label: t('player-song-pads-no-set'), hint })
    // (not said to be missing before they have been looked for)
    if (this._padSets && own && !sets.some(({ id }) => id === own))
      options.push({ value: own, label: t('player-song-pads-missing') })
    const chosen = options.find(({ value }) => value === own)?.label ?? ''
    // (the default is every song's, so it is not changed here but in the settings, which this opens)
    options.push({ value: CHANGE_DEFAULT, label: t('player-song-pads-change-default') })
    return html`<player-menu
      class="song-pads"
      .label=${t(own ? 'player-song-pads-label' : 'player-song-pads-label-default', { value: chosen })}
      .name=${t(own ? 'player-song-pads-own' : 'player-song-pads-by-default')}
      .value=${chosen}
      .heading=${t('player-song-pads')}
      .current=${own}
      .options=${options}
      @bar-menu:choose=${this._chooseSongPads}
    ></player-menu>`
  }

  async _chooseSongPads({ value }: BarMenuChooseEvent): Promise<void> {
    if (value === CHANGE_DEFAULT) {
      this._toggleSettings()
      await this.updateComplete
      await this.renderRoot.querySelector('media-player-settings')?.showPads()
    } else document.dispatchEvent(new PadSetChoiceEvent(value || undefined))
  }

  override render() {
    // With neither the pads nor the click on offer, there are only the keys and the settings
    const anything = this._padsEnabled || this._metronomeGlobalEnabled
    return html`
      <app-modal
        heading=${t('player-settings-heading')}
        .open=${this._showingSettings}
        @app-modal:close=${this._closeSettings}
      >
        ${
          // Kept once opened (it follows changes made elsewhere): closing it does not lose a pad set being uploaded, or why one failed
          this._settingsOpened ? html`<media-player-settings folds></media-player-settings>` : ''
        }
      </app-modal>

      ${this._renderTab()}

      <div class="deck" ?inert=${this._collapsed}>
        ${
          anything
            ? html`
              ${this._renderDisplay()}
              <div class="mixer">
                ${this._metronomeGlobalEnabled ? this._renderClickChannel() : ''}
                ${this._padsEnabled ? this._renderPadsChannel() : ''}
              </div>
            `
            : ''
        }
        <!-- The bottom row: the settings and the song's pads here, and the tab's keys over the rest of it -->
        <div class="deck-foot">
          <button class="key settings" @click=${this._toggleSettings} aria-label=${t('player-settings')} title=${t('player-settings')}>
            <app-icon name="settings" size="22"></app-icon>
          </button>
          ${this._padsEnabled ? this._renderSongPads() : ''}
        </div>
      </div>
    `
  }
}

// Define the custom element
customElements.define('media-player', MediaPlayer)

declare global {
  interface HTMLElementTagNameMap {
    'media-player': MediaPlayer
  }
}
