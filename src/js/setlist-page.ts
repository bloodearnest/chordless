import {
  type AppHeader,
  EditModeToggleEvent,
  HeaderInfoClickEvent,
  HeaderShareClickEvent,
} from '../components/app-header.ts'
import type { AppModal } from '../components/app-modal.ts'
import { CapoChangeEvent, type CapoSelector } from '../components/capo-selector.ts'
import { ChooseReplacementEvent, ReplaceDeletedSongEvent } from '../components/deleted-song-note.ts'
import type { EditScope, EditScopeDialog } from '../components/edit-scope-dialog.ts'
import { KeyChangeEvent, type KeySelector } from '../components/key-selector.ts'
import {
  type MusicalMetadataDisplay,
  SongSettingsClickEvent,
} from '../components/musical-metadata-display.ts'
import { MenuOverviewClickEvent, MenuSongClickEvent, type NavMenu } from '../components/nav-menu.ts'
import { PitchChangeEvent, type PitchSelector } from '../components/pitch-selector.ts'
import {
  type SetlistBar,
  SetlistBarPitchEvent,
  SetlistBarTuningEvent,
} from '../components/setlist-bar.ts'
import { SetlistDetailsIdentifyEvent } from '../components/setlist-details-form.ts'
import {
  SetlistInfoDeleteEvent,
  type SetlistInfoDialog,
  SetlistInfoMoveEvent,
  SetlistInfoSaveEvent,
} from '../components/setlist-info-dialog.ts'
import { PrintRequestEvent, type SetlistPrintDialog } from '../components/setlist-print-dialog.ts'
import {
  type SetlistShare,
  SetlistShareChangeEvent,
  SetlistSharePrintEvent,
} from '../components/setlist-share.ts'
import { type SongBar, SongBarStructureEvent, SongBarVersionEvent } from '../components/song-bar.ts'
import type { SongDisplay } from '../components/song-display.ts'
import { type SongInfoDialog, SongRangeChangedEvent } from '../components/song-info-dialog.ts'
import {
  BpmChangeEvent,
  PadSetChoiceEvent,
  SongDisplayChangeEvent,
  SongResetClickEvent,
  type SongSettingsPopover,
} from '../components/song-settings-popover.ts'
import type { SongStructureDialog } from '../components/song-structure-dialog.ts'
import type { SongVersionDialog } from '../components/song-version-dialog.ts'
import { StructureJumpEvent } from '../components/structure-viewer.ts'
import { findSetlistSpace, openDefaultSpace } from './all-spaces.ts'
import { canShareAnnotations, withAnnotations } from './annotations/store.ts'
import { DoubleClickToggleEvent, SongChangeEvent } from './app-events.ts'
import { DataChangeEvent, touches } from './data-changes.ts'
import type {
  Setlist,
  SetlistEntry,
  SharedChartAnnotation,
  SongWithContent,
  Space,
} from './data-types.ts'
import { type ChordlessDB, NO_CHANGE, openSpace, type RemovedSetlist } from './db.ts'
import { runningAsIosApp } from './install.ts'
import { type PitchId, pitchSemitones } from './instrument-pitch.ts'
import { leaderName, normalizeEmail, resolvePerson } from './leaders.ts'
import { goLive, leaveLive } from './live.ts'
import { getLiveSyncCanLead, LiveFollowEvent, LiveSyncStatusEvent } from './live-sync-status.ts'
import { goTo, setPageTitle } from './navigation.ts'
import { preloadPadKey, preloadPadKeysForSongs } from './pad-set-service.ts'
import { ChordProParser } from './parser.ts'
import { chosenMeId, getSignedInUser, getSpacePeople, identifyMe, settleLeader } from './people.ts'
import {
  CapoPreferenceEvent,
  getCapoPreference,
  getLearnedWindowLevel,
  getNashvilleMinor,
  getPitchControlsPreference,
  getPitchPreference,
  getScrollToTopOnSwipe,
  getStructureViewer,
  getTelemetryPreference,
  getTuningPreference,
  getWindowSetting,
  PitchControlsEvent,
  PitchPreferenceEvent,
  SectionDefaultsEvent,
  StructureViewerEvent,
  setLearnedWindowLevel,
  TuningPreferenceEvent,
} from './preferences.ts'
import { buildUrl, type Route } from './router.ts'
import type { Score } from './score.ts'
import { attachCues, keepSheet, scoreWithKey, shownSheet, showScore } from './score-shown.ts'
import { AddSongModal } from './setlist/add-song-modal.ts'
import { AnnotationsController } from './setlist/annotations-controller.ts'
import { enterEditMode, isEditMode, leaveEditMode } from './setlist/edit-mode-ui.ts'
import { autohideHeader } from './setlist/header-autohide.ts'
import { listenForNavigationKeys } from './setlist/keyboard-navigation.ts'
import { type LayoutWatcher, watchLayout } from './setlist/layout-check.ts'
import {
  afterMove,
  carryToVersions,
  clearSetlistLocalState,
  loadSetlistLocalState,
  loadSetlistPitch,
  loadSetlistTuning,
  loadSongPitches,
  renumberSongs,
  SetlistStateTakenEvent,
  sameSong,
  saveSetlistLocalState,
  saveSetlistPitch,
  saveSetlistTuning,
  saveSongPitch,
} from './setlist/local-state.ts'
import { OverviewController } from './setlist/overview-controller.ts'
import {
  buildPrintSongs,
  makePdf,
  type PrintHost,
  printChoices,
  printSongs,
  sharePdf,
} from './setlist/print-controller.ts'
import { buildRuntimeSongs, parseTempoMetadata, type RuntimeSong } from './setlist/runtime-songs.ts'
import { isJump } from './setlist/scroll-distance.ts'
import { SectionController } from './setlist/section-controller.ts'
import { SetlistHeader } from './setlist/setlist-header.ts'
import {
  NEAR_RADIUS,
  SCROLL_SETTLE_MS,
  SHEET_KEEP_EXTRA,
  songsToDraw,
  songsToDrop,
} from './setlist/song-window.ts'
import { WindowTuner, windowLevel } from './setlist/window-tuner.ts'
import { controlsSetlist, isSomeoneElses, type Me } from './setlist-control.ts'
import { findSongs } from './song-choice.ts'
import { getSongUserPrefs, setSongUserPref } from './song-user-prefs.ts'
import { getLibrarySongs } from './song-utils.ts'
import { entryPlaying, namesOf } from './song-versions.ts'
import { songSelectLink } from './songselect-link.ts'
import { ensureDefaultSpace, getSpaceById, listSpaces, onChordless, syncsBack } from './space.ts'
import { hasUnsentChanges } from './space-data-runtime.ts'
import { spaceTitle } from './space-label.ts'
import { transferSetlists } from './space-transfer.ts'
import { libraryStructure, type ViewerEntry, viewerEntries } from './structure-viewer.ts'
import { sungOrderOf } from './sung-order.ts'
import { describeSetlistChange } from './sync/setlist-diff.ts'
import { setlistContentHash } from './sync/setlist-hash.ts'
import { mayChangeSetlist } from './team-roles.ts'
import { afterPaint } from './telemetry/frames.ts'
import {
  editModeEntered,
  endSetlistSession,
  songShown,
  songTransposed,
  startSetlistSession,
} from './telemetry/setlist-session.ts'
import { t } from './text.ts'
import { toast } from './toast.ts'
import { transposeKeyName, transposeSong } from './transpose.ts'
import type { Tuning } from './tuning.ts'
import { normalizeCapo } from './utils/capo.ts'
import { formatSetlistDate, setlistTitle } from './utils/date-utils.ts'
import { errorMessage } from './utils/errors.ts'
import { showStatusMessage } from './utils/status-message.ts'
import type { ViewState } from './views/page-view.ts'

// Configuration constants

const CONFIG = {
  // Scrolling
  KEYBOARD_SCROLL_AMOUNT: 200, // px - scroll distance for up/down arrows

  // Intersection Observer
  SCROLL_RESET_DELAY: 700, // ms - after a swipe, before the song left is put back to its top
  VISIBILITY_THRESHOLD: 0.5, // 50% - section must be this visible to be considered "current"
}

/** What the page keeps of itself for when the user comes back: how far each section was scrolled */
export interface SetlistPageState extends ViewState {
  scrolls?: Record<string, number>
}

/**
 * The setlist page: the overview of a setlist and each of its songs, side by
 * side in a scroll-snap row, with the header, edit mode and the menu's song list.
 *
 * Shown by SetlistView, which starts it, tells it when the route changes
 * (routeChanged) and disposes of it when the view is left: everything it does to
 * the window, the document, <body> and the menu is undone then.
 *
 * Which song is showing is the route (/setlist/<id>/song/<n>). To move, it
 * navigates (navigateTo); the route change then shows the song.
 */
export class SetlistPage {
  root: HTMLElement
  _restoredState: SetlistPageState | undefined
  /** Where a song of this setlist is: the setlist's own route, or a share's */
  _routeFor: (songIndex: number) => Route
  /** A setlist received by link: nothing to edit, and nothing of a space's */
  _readOnly: boolean
  _setlistId: string
  _spaceId?: string
  /** The song the route names, until the setlist has been shown (then the page follows the route) */
  _initialSongIndex: number
  _starting = true
  /** The songs shown as their melody sheet and not their lyrics, by place in the setlist: each song's own */
  _melodyOn = new Set<number>()
  /** When the page was made, to say how long the setlist took to show */
  _createdAt = performance.now()
  _abort: AbortController
  _disposed: boolean
  db: ChordlessDB | null
  parser: ChordProParser
  /** The song being shown, -1 for the overview; NaN until the setlist has been shown */
  currentSongIndex: number
  songs: RuntimeSong[]
  currentSetlistId: string | null
  currentSetlist: Setlist | undefined
  sections: SectionController
  annotations: AnnotationsController
  /** What the header shows */
  header: SetlistHeader
  sectionObserver: IntersectionObserver | null
  /** The overview, and its edit mode */
  overview: OverviewController
  _capoEnabled: boolean
  /** How the guitar is tuned for this setlist, or null for the device's (docs/PERSONAL_LAYER.md) */
  _tuning: Tuning | null = null
  /**
   * Whether the person using the device may change the setlist for everyone (docs/PERSONAL_LAYER.md): what the page offers. A
   * change to what everyone has is asked about first if the setlist is someone else's (`_agreeToChange`)
   */
  _mayControl = true
  /** Whether such a change is made without asking: they may, and it is their setlist or they have said that they mean to */
  _controls = true
  /** The setlist, someone else's, that they said they mean to change for everyone: asked once, while the page is open */
  _agreedFor: string | null = null
  /** Whether the instrument pitch controls are on (docs/PERSONAL_LAYER.md) */
  _pitchEnabled: boolean = getPitchControlsPreference()
  /** The instrument pitch for this setlist, or null for the device's */
  _pitch: PitchId | null = null
  _setlistDetailsSaveHandler?: (event: SetlistInfoSaveEvent) => void
  _rangeChangedHandler?: (event: SongRangeChangedEvent) => void
  _setlistDeleteHandler?: (event: SetlistInfoDeleteEvent) => void
  _setlistMoveHandler?: (event: SetlistInfoMoveEvent) => void
  _identifyHandler?: (event: SetlistDetailsIdentifyEvent) => void
  /** Songs to draw next, nearest to the one in view first, one a frame (docs/LAZY_SONGS.md) */
  _drawQueue: number[] = []
  /** Songs to take away after them, the furthest first, one a frame */
  _dropQueue: number[] = []
  _drawFrame = 0
  _drawWait?: ReturnType<typeof setTimeout>
  /** Until when the page is taken to be scrolling: songs are not drawn or taken away while it is */
  _scrollingUntil = 0
  /** How far from the one in view a song is kept, where something sets it (the tests): else the window's level says */
  _keepRadius: number | undefined = undefined
  /** Tunes how far ahead songs are drawn to what this device can do (`getWindowSetting`: unless pinned) */
  _tuner = new WindowTuner(getLearnedWindowLevel(), setLearnedWindowLevel)
  /** When the last of a run of frames that drew songs was, to tell a long one: unset when the run stops */
  _lastDrawFrame: number | undefined = undefined
  _layout?: LayoutWatcher
  _swipeChecked = false
  /** How many songs were drawn when the setlist was first shown, for the report of it opening */
  _drawnAtOpen = 0
  /** How far a song that was not drawn yet was scrolled, to put back when it is (by its section's id) */
  _scrollsWhenDrawn = new Map<string, number>()
  _lastVisibleSection?: string | null
  _isProgrammaticScroll?: boolean
  _programmaticScrollTimeout?: ReturnType<typeof setTimeout>
  _onSectionDefaultsChanged: () => void
  _onCapoPreferenceChange: () => void
  _onLiveChange: () => void
  _addSongModal: AddSongModal

  /**
   * @param options.root the view this page is in: it looks for its elements there
   * @param options.restoredState what captureViewState() gave when the page was left, if it is
   *   being come back to
   * @param options.spaceId the space already found when checking the setlist link
   * @param options.db the local IndexedDB database for a setlist received by link
   * @param options.routeFor the route of a song (or the overview, -1) of this setlist; defaults
   *   to the setlist's own
   * @param options.readOnly for a setlist received by link
   */
  constructor({
    root,
    setlistId,
    songIndex = -1,
    restoredState = undefined,
    spaceId,
    db = null,
    routeFor = undefined,
    readOnly = false,
  }: {
    root: HTMLElement
    setlistId: string
    songIndex?: number
    restoredState?: SetlistPageState
    spaceId?: string
    db?: ChordlessDB | null
    routeFor?: (songIndex: number) => Route
    readOnly?: boolean
  }) {
    this.root = root
    this._routeFor =
      routeFor ??
      (index => ({
        name: 'setlist',
        setlistId: this._setlistId,
        songIndex: index,
        ...(this._melodyOn.has(index) ? { melody: true as const } : {}),
      }))
    this._readOnly = readOnly
    this._restoredState = restoredState
    this._setlistId = setlistId
    this._spaceId = spaceId
    this._initialSongIndex = songIndex
    // Aborted by dispose(): the listeners that outlive the view are added with its signal
    this._abort = new AbortController()
    this._disposed = false
    this.db = db // Opened in start() unless given
    this.parser = new ChordProParser()
    this.currentSongIndex = Number.NaN
    this.songs = []
    this.currentSetlistId = null
    this.currentSetlist = undefined
    // Track section visibility state: { songIndex: { sectionIndex: { hideMode: 'none'|'section'|'chords'|'lyrics' } } }
    this.sections = new SectionController(this)
    this.annotations = new AnnotationsController(this)
    this.header = new SetlistHeader(this)
    this.sectionObserver = null
    this.overview = new OverviewController(this)
    this._capoEnabled = getCapoPreference()
    this._onSectionDefaultsChanged = this._handleSectionDefaultsChanged.bind(this)
    this._onCapoPreferenceChange = this._handleCapoPreferenceChange.bind(this)

    this._onLiveChange = () => this.header.refreshLive()

    this._addSongModal = new AddSongModal({
      root: this.root,
      getDb: () => this._database(),
      onPick: song => this.addSongToSetlist(song),
    })
  }

  /** The space the setlist is in (a section's song may have preferences of the user's) */
  spaceId(): string {
    return this._database().spaceId
  }

  /** The space the setlist is in */
  async _space(): Promise<Space> {
    /* v8 ignore next -- the setlist's database is a space's, which is kept */
    return (await getSpaceById(this.spaceId())) ?? (await ensureDefaultSpace())
  }

  /** The space's database; start() opens it */
  _database(): ChordlessDB {
    if (!this.db) throw new Error('The setlist page has not been started')
    return this.db
  }

  /** This setlist is open: join its room, so changes others make arrive at once (docs/LIVE_SYNC.md) */
  _joinRoom(setlist: Setlist) {
    goLive(this.header.liveUrl(), setlistTitle(setlist, 'short'), this._database().spaceId)
    this.header.refreshLive()
  }

  async start() {
    // (before anything is shown: the header's buttons work as soon as it shows the setlist)
    this._listenToControls()
    // The setlist's own space, whichever space the app was last in (setlist ids are unique across spaces)
    if (!this.db) {
      const spaceId = this._spaceId ?? (await findSetlistSpace(this._setlistId))?.id
      /* v8 ignore next 2 -- a setlist that is in no space is shown as not found, by the page */
      this.db = spaceId ? await openSpace(spaceId) : await openDefaultSpace()
    }

    await this.renderSetlist(this._setlistId, this._initialSongIndex)
    this._starting = false
    if (this._disposed) return
    // (not waited for: looking for the lead sheets must not hold up the page's controls)
    void this._startSession()

    this.setupKeyboardNavigation()
    const header = this.root.querySelector<AppHeader>('#app-header')
    if (header) {
      autohideHeader({
        header,
        root: this.root,
        songShown: () => this.currentSongIndex >= 0,
        signal: this._abort.signal,
      })
    }
    this.setupDoubleClickToggle()
    this.setupChangedSetlists()
    this.setupNavigationMenu()

    const { signal } = this._abort
    // (a screen turned can leave the layout wrong on an iPad: checked, reported and mended)
    this._layout = watchLayout({ root: this.root, container: () => this._songContainer(), signal })
    // (the row has been seen stopped between two songs, and a button squashed, with no turn of the
    // screen: so it is checked when the setlist is opened, and after the first swipe, as well)
    this._layout.checkSoon('open')
    // (what is drawn or taken away waits for the page to stop scrolling: capture, as scroll does not bubble)
    window.addEventListener('scroll', () => this._rowScrolling(), {
      signal,
      capture: true,
      passive: true,
    })
    window.addEventListener('storage', this._onSectionDefaultsChanged, { signal })
    window.addEventListener(SectionDefaultsEvent.type, this._onSectionDefaultsChanged, { signal })
    window.addEventListener('storage', this._onCapoPreferenceChange, { signal })
    window.addEventListener(CapoPreferenceEvent.type, this._onCapoPreferenceChange, { signal })
    window.addEventListener(StructureViewerEvent.type, () => this.#showStructures(), {
      signal,
    })
    window.addEventListener(TuningPreferenceEvent.type, () => this._applyTuning(), { signal })
    window.addEventListener(PitchControlsEvent.type, () => this._handlePitchControlsChange(), {
      signal,
    })
    window.addEventListener(PitchPreferenceEvent.type, () => this._applyPitch(), { signal })
    window.addEventListener(LiveSyncStatusEvent.type, this._onLiveChange, { signal })
    // (a leader sent everyone to a song of this setlist)
    window.addEventListener(
      LiveFollowEvent.type,
      ({ place }) => {
        if (place.setlist === this.currentSetlist?.id && place.song < this.songs.length)
          this.navigateTo(place.song, { replace: this.currentSongIndex >= 0 })
      },
      { signal }
    )
  }

  /** How many of the setlist's songs have a lead sheet in this space (what a song with none shows is a greyed-out button), for the report of it opening */
  async _scoresIn(setlist: Setlist): Promise<number | undefined> {
    try {
      const database = this._database()
      const found = await Promise.all(setlist.songs.map(entry => database.getScore(entry.songUuid)))
      return found.filter(Boolean).length
      /* v8 ignore start -- a database that cannot be read: the report goes without the count */
    } catch {
      return undefined
    }
    /* v8 ignore stop */
  }

  /**
   * What drawing the setlist took, which `openMs` leaves out: the songs near the one in view are
   * drawn (docs/LAZY_SONGS.md; every song was, before, and a browser without `content-visibility`,
   * Safari before 18, laid all of them out). The first paint is when something could be seen;
   * settled is when the displays drawn by then have rendered and the browser has painted after
   * it. Nothing is measured when reports are off.
   */
  async _timeDrawing(timeoutMs?: number): Promise<{
    firstPaintMs?: number
    settledMs?: number
    domElements?: number
    drawn?: number
  }> {
    if (!getTelemetryPreference()) return {}
    const first = await afterPaint(timeoutMs)
    const displays = Array.from(this.root.querySelectorAll<SongDisplay>('song-display'))
    await Promise.all(displays.map(display => display.updateComplete))
    const settled = await afterPaint(timeoutMs)
    let domElements = this.root.getElementsByTagName('*').length
    for (const shadow of displays
      .map(display => display.shadowRoot)
      .filter(root => root !== null)) {
      domElements += shadow.querySelectorAll('*').length
    }
    return {
      ...(first === null ? {} : { firstPaintMs: first - this._createdAt }),
      ...(settled === null ? {} : { settledMs: settled - this._createdAt }),
      domElements,
      drawn: this._drawnAtOpen,
    }
  }

  /** The setlist is shown: its session begins (docs/OBSERVABILITY.md) */
  async _startSession() {
    const setlist = this.currentSetlist
    if (!setlist) return
    // (taken before looking for the lead sheets, which is not part of how long the setlist took to show)
    const openMs = performance.now() - this._createdAt
    const [scores, drawn] = await Promise.all([this._scoresIn(setlist), this._timeDrawing()])
    if (this._disposed) return
    startSetlistSession({
      layout: this._layout?.summary,
      setlistId: setlist.id,
      date: setlist.date,
      songs: this.songs.length,
      scores,
      ccli: this.songs.flatMap(song => song._canonicalSong?.ccliNumber ?? []),
      source: this._readOnly ? 'share' : 'library',
      openMs,
      ...drawn,
      window: `${getWindowSetting() === 'auto' ? 'auto' : 'pinned'}:${getWindowSetting() === 'auto' ? this._tuner.level : getWindowSetting()}`,
      hasUnsent: hasUnsentChanges,
    })
    // (the page may already show a song: it was made with the route)
    this._reportSong()
  }

  /** What song is in view, for the session's reports (docs/OBSERVABILITY.md) */
  _reportSong() {
    // (a mark in the timeline of Safari's Web Inspector, when someone records one for a slow device
    // (`src/ios-debugging.html`): which song is in view, by its number in the setlist. A call that does nothing
    // when no recording is on)
    console.timeStamp(this.currentSongIndex >= 0 ? `song ${this.currentSongIndex + 1}` : 'overview')
    const song = this.currentSongIndex >= 0 ? this.songs[this.currentSongIndex] : null
    songShown(
      song && { songId: song.songId, index: song.songIndex },
      this._drawnCount(),
      this._melodyOn.size
    )
  }

  /** How far each song (and the overview) is scrolled, to put back if the user returns */
  captureViewState(): SetlistPageState | undefined {
    const scrolls: Record<string, number> = {}
    for (const section of this.root.querySelectorAll<HTMLElement>('.section')) {
      if (section.scrollTop) scrolls[section.id] = section.scrollTop
    }
    // (a song that is not drawn now has no scrolling, and its place is kept for when it is)
    for (const [id, top] of this._scrollsWhenDrawn) scrolls[id] ??= top
    return Object.keys(scrolls).length > 0 ? { scrolls } : undefined
  }

  /** Put the sections back where they were scrolled to (once: a reload of the setlist is a fresh start) */
  _restoreScrolls() {
    const scrolls = this._restoredState?.scrolls
    this._restoredState = undefined
    for (const [id, top] of Object.entries(scrolls ?? {})) {
      // (songs start at their top, the one shown apart)
      if (getScrollToTopOnSwipe() && id !== this._lastVisibleSection) continue
      const section = this.root.querySelector<HTMLElement>(`#${id}`)
      if (!section) continue
      section.scrollTop = top
      // (a song not drawn yet has nothing to scroll: put back when it is)
      if (id.startsWith('song-') && !this._songDrawn(Number(id.slice(5)))) {
        this._scrollsWhenDrawn.set(id, top)
      }
    }
  }

  /** The route changed within this setlist: show the song it names */
  routeChanged(route: { songIndex: number; melody?: true }) {
    // (back, back: the route can move on while the setlist is still loading, and what is shown
    // when it has loaded is the route as it is then)
    if (this._starting) {
      this._initialSongIndex = route.songIndex
      this._setMelodyOn(route.songIndex, route.melody)
      return
    }
    if (this._disposed || !this.currentSetlist) return
    const index = route.songIndex
    if (
      index >= 0 &&
      index < this.songs.length &&
      this._melodyOn.has(index) !== Boolean(route.melody)
    ) {
      void this.setMelodyMode(index, Boolean(route.melody), { fromRoute: true })
    }
    const section = index >= 0 ? `song-${index}` : 'overview'
    // Already showing it, e.g. the route is catching up with a swipe
    if (section !== this._lastVisibleSection) {
      if (index < 0) this.showOverview(false)
      else if (index < this.songs.length) this.showSong(index, false)
    }
    this.updateNavigationMenu()
  }

  /**
   * Go to a song, or the overview (-1). Moving from the overview into a song adds
   * to the history, and back to the overview undoes it; song to song replaces.
   */
  navigateTo(index: number, { replace = false }: { replace?: boolean } = {}) {
    return goTo(buildUrl(this._routeFor(index)), { replace })
  }

  /** Undo what this page did outside its own elements */
  dispose() {
    if (this._disposed) return
    this._disposed = true
    this._abort.abort()
    leaveLive(this.header.liveUrl())
    this.sectionObserver?.disconnect()
    clearTimeout(this._programmaticScrollTimeout)
    cancelAnimationFrame(this._drawFrame)
    clearTimeout(this._drawWait)
    this._drawQueue = []
    this._dropQueue = []

    // A drag in progress, and the listeners for the next
    this.overview.dispose()

    // Edit mode is on <body>, which outlives the view; leaving it saves, as exiting does
    this.exitEditMode()

    // The menu is the shell's: take the setlist's songs out of it
    const navMenu = document.getElementById('nav-menu') as NavMenu | null
    if (navMenu) {
      navMenu.songs = []
      navMenu.setlistTitle = 'Setlist'
      navMenu.showOverviewLink = false
    }

    // Nothing is current any more (what is playing carries on)
    this.dispatchSongChange(null)
    endSetlistSession()
  }

  /**
   * Show the setlist as it is in the database. `songIndex` is the song to show (-1: the overview);
   * `keepSongId` is one to stay on instead, wherever it now is in the setlist, else the overview.
   */
  async renderSetlist(setlistId: string, songIndex = -1, keepSongId?: string) {
    try {
      // Load setlist from IndexedDB
      const setlist = await this._database().getSetlist(setlistId, { refreshMetadata: true })
      // (the view can be left while this loads: back, back. A page that is gone shows nothing)
      if (this._disposed) return

      if (!setlist) {
        console.error('[ERROR] Setlist not found in IndexedDB:', setlistId)
        const container = this.root.querySelector<HTMLElement>('.song-container')
        showStatusMessage(container, {
          message: t('setlist-not-found'),
          state: 'error',
        })
        return
      }

      await this._settleControls(setlist)

      if (setlist.songs.length === 0) {
        console.warn('[WARN] Setlist has no songs')

        // Set instance variables for empty setlist
        this.songs = []
        this.currentSetlistId = setlistId
        this.currentSetlist = setlist
        this.header.refreshShare()
        this._joinRoom(setlist)
        this.overview.attach(null)

        // Update header to show setlist info
        this.header.show(null, true)

        // Clear container (will show Add Song button via overview)
        const container = this._songContainer()
        container.textContent = ''
        container.appendChild(this.renderFullSetlist([]))

        // Show overview immediately
        if (songIndex >= 0) this.navigateTo(-1, { replace: true })
        requestAnimationFrame(() => {
          if (!this._disposed) this.showOverview(true)
        })

        return
      }

      // Parse each song on-demand
      const songs = await buildRuntimeSongs(setlist, {
        db: this._database(),
        parser: this.parser,
      })
      if (this._disposed) return

      // Store songs for navigation
      this.songs = songs
      this.currentSetlistId = setlistId
      this.currentSetlist = setlist
      this.header.refreshShare()
      this._joinRoom(setlist)

      // Kick off background pad caching for all keys in this setlist
      preloadPadKeysForSongs(this.songs)

      // (a song may play another version than when this person last saw it: what they keep for it goes with it)
      await this.#carryToVersions()
      // The annotations on each song, to draw with it
      await this.annotations.load()
      /* v8 ignore next -- the view can be left while the annotations load: the guard every load here has */
      if (this._disposed) return

      // Initialize section states (load saved overrides for this setlist)
      this.sections.states = {}
      this.loadState()

      if (keepSongId) {
        songIndex = songs.findIndex(song => song._setlistEntry.songId === keepSongId)
      }
      // Which view to start in comes from the route, as it is now; a song that isn't there means the overview
      if (this._starting) songIndex = this._initialSongIndex
      const shouldShowSongDirectly = songIndex >= 0 && songIndex < songs.length
      if (songIndex >= 0 && !shouldShowSongDirectly) this.navigateTo(-1, { replace: true })

      // Render all songs on one page
      const container = this._songContainer()
      // Clear container and append fragment
      container.textContent = ''
      // (a browser with no `content-visibility` has the songs that are far from the one in view hidden: `_showNear`)
      container.toggleAttribute('data-hide-far', !CSS.supports('content-visibility', 'auto'))
      const fragment = this.renderFullSetlist(songs)
      container.appendChild(fragment)
      // (the song to show is drawn now, before it is scrolled to; the ones near it follow)
      const shown = shouldShowSongDirectly ? songIndex : -1
      this._drawnAtOpen = songsToDraw(shown, songs.length, this._window().ahead).length
      void this._drawAround(shown)
      this.sections.applyAll(container)

      // If going directly to a song, scroll to it immediately (before layout/paint)
      if (shouldShowSongDirectly) {
        const targetSection = container.querySelector(`#song-${songIndex}`) as HTMLElement
        // Set scroll position immediately, before browser paints
        // scrollTo, not scrollLeft: the stylesheet's smooth scrolling would animate that
        container.scrollTo({ left: targetSection.offsetLeft, behavior: 'instant' })
      }

      // Set up initial view state (no scrolling on page load)
      if (shouldShowSongDirectly) {
        // Song is already visible from pre-render setup above
        this._lastVisibleSection = `song-${songIndex}`
        this.currentSongIndex = songIndex
        void this.applyMelodyMode(songIndex)
        this.header.show(this.songs[songIndex], true) // true = instant, no animation
        this.exitEditMode()
        this.dispatchSongChange(this.songs[songIndex])
      } else {
        // Default to overview (already visible)
        this._lastVisibleSection = 'overview'
        this.currentSongIndex = -1
        this.header.show(null, true) // true = instant, no animation
        this.exitEditMode()
        this.dispatchSongChange(null)
      }
      this.updateNavigationMenu()

      // Wait for layout to complete before other setup
      requestAnimationFrame(() => {
        if (this._disposed) return
        // Set up drag-and-drop (only enabled in edit mode)
        this.overview.resume()

        // Set up section control buttons
        this.sections.listen()
        this.annotations.listen(this._abort.signal)

        // Apply saved state to sections
        this.sections.applyAll()

        // Set up key selector
        this.header.showCurrentKey()
        this.header.showCurrentCapo()

        // Set up Intersection Observer to auto-detect current song
        this.setupSectionObserver()

        this._restoreScrolls()
      })
    } catch (error) {
      console.error('Error loading setlist:', error)
      const container = this.root.querySelector<HTMLElement>('.song-container')
      showStatusMessage(container, {
        message: 'Error loading songs. Please check the console.',
        state: 'error',
      })
      this.overview.attach(null)
    }
  }

  _songContainer(): HTMLElement {
    const container = this.root.querySelector<HTMLElement>('.song-container')
    if (!container) throw new Error('The setlist page has no song container')
    return container
  }

  /** The URL follows a swipe to another song or the overview (not a new history entry) */
  _replaceHistoryForSong(index: number) {
    this.navigateTo(index, { replace: true })
  }

  _replaceHistoryForOverview() {
    this.navigateTo(-1, { replace: true })
  }

  /** A song's chart, as the page has capo, tuning, pitch and annotations now */
  _makeSongDisplay(song: RuntimeSong, index: number): SongDisplay {
    const display = document.createElement('song-display')
    display.parsed = song.parsed
    display.order = sungOrderOf(song)
    display.annotations = this.annotations.chartAnnotations(index)
    this.#showStructure(index)
    this.#showDeleted(song, index)
    display.songIndex = song.songIndex
    display.capo = this._capoEnabled ? song.currentCapo || 0 : 0
    display.tuning = this._tuningForDisplay()
    display.pitch = this._pitchForDisplay(song)
    return display
  }

  /**
   * The order a song is sung in (docs/RECONCILE.md, "The structure viewer"): the leader's for this setlist, or the library's. With its
   * lead sheet only the leader's, as the sheet does not say it
   */
  structureOf(song: RuntimeSong, asSheet: boolean): ViewerEntry[] {
    if (!getStructureViewer()) return []
    const structure = song._setlistEntry.structure ?? (asSheet ? null : libraryStructure(song.form))
    return viewerEntries(structure, song.form, song.parsed.sections)
  }

  /** That order, in the corner of the song's place in the row, or nothing there. Over a lead sheet there is nothing in it to go to */
  #showStructure(index: number): void {
    const song = this.songs[index]
    const section = this.root.querySelector<HTMLElement>(`#song-${index}`)
    if (!song || !section) return
    const asSheet = this._melodyOn.has(index)
    const entries = this.structureOf(song, asSheet)
    const shown = section.querySelector('structure-viewer')
    if (!entries.length) {
      shown?.remove()
      return
    }
    const viewer = shown ?? document.createElement('structure-viewer')
    viewer.songIndex = index
    viewer.entries = asSheet ? entries.map(entry => ({ ...entry, index: null })) : entries
    if (!shown) section.prepend(viewer)
  }

  /** Over a song that was deleted from the library: what can be played instead, for whoever may change it */
  #showDeleted(song: RuntimeSong, index: number): void {
    const section = this.root.querySelector(`#song-${index}`) as HTMLElement
    const shown = section.querySelector('deleted-song-note')
    const stored = song._canonicalSong
    if (!stored?.deletedAt) {
      shown?.remove()
      return
    }
    const note = shown ?? document.createElement('deleted-song-note')
    note.song = stored
    note.db = this._database()
    note.songIndex = index
    note.editable = this.mayChangeSong(song)
    note.playsIn = song.currentKey
    if (!shown) section.prepend(note)
  }

  /** The structure viewer was turned on or off: nothing else of the page changes */
  #showStructures(): void {
    for (const index of this.songs.keys()) if (this._songDrawn(index)) this.#showStructure(index)
  }

  /** Scroll a song to one of its sections: to the top of what is seen of it, under the header where that is over the page (a phone) */
  #goToSection({ songIndex, sectionIndex }: StructureJumpEvent): void {
    const song = this.root.querySelector<HTMLElement>(`#song-${songIndex}`)
    const section = song?.querySelector<SongDisplay>('song-display')?.sectionAt(sectionIndex)
    if (!song || !section) return
    const room = Number.parseFloat(getComputedStyle(song).paddingTop)
    const from = song.getBoundingClientRect().top + room
    song.scrollBy({ top: section.getBoundingClientRect().top - from, behavior: 'smooth' })
  }

  /** Whether a song has its chart in the page yet (docs/LAZY_SONGS.md) */
  _songDrawn(index: number): boolean {
    return this.root.querySelector(`#song-${index} song-display`) !== null
  }

  /**
   * Put a song's chart in its place in the row. The chart is in the page when this returns its
   * promise (what has to wait for the chart to be drawn waits for that), and the song is drawn the
   * same way as one drawn again after an edit: with the section states, and as its lead sheet
   * if it is shown as one. Nothing if it is already drawn, or has no chart.
   */
  async _drawSong(index: number): Promise<void> {
    const song = this.songs[index]
    const section = this.root.querySelector<HTMLElement>(`#song-${index}`)
    const content = section?.querySelector<HTMLElement>('.song-content')
    if (!song?.parsed || !section || !content || this._songDrawn(index)) return
    console.timeStamp(`draw ${index + 1}`)
    const display = this._makeSongDisplay(song, index)
    content.appendChild(display)
    if (song.missing) {
      // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
      const note = document.createElement('p')
      note.textContent = t('space-data-missing-song')
      // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
      const link = document.createElement('a')
      link.href = songSelectLink({ title: song.title, ccli: song.ccliNumber ?? null })
      link.target = '_blank'
      link.rel = 'noopener'
      link.textContent = t('space-data-get-song')
      content.append(note, link)
    }
    // Wait for Lit to render the shadow DOM contents
    await display.updateComplete
    if (this._disposed) return
    await customElements.whenDefined('song-section')
    this.sections.applyAll(section)
    const top = this._scrollsWhenDrawn.get(section.id)
    if (top !== undefined) {
      this._scrollsWhenDrawn.delete(section.id)
      section.scrollTop = top
    }
    // (its bars are its lead sheet's, however it comes to be seen: it is swiped to as often as it is opened)
    await this.applyMelodyMode(index)
  }

  /** How many songs are drawn now */
  _drawnCount(): number {
    return this.root.querySelectorAll('song-display').length
  }

  /**
   * Take a song's chart out of the page, keeping its place in the row. Where it was scrolled to is kept,
   * to put back if it is drawn again, unless songs start at their top. (A song drawn without limit
   * was slow to scroll, and slower to the end of a long setlist.)
   */
  _undrawSong(index: number): void {
    const section = this.root.querySelector<HTMLElement>(`#song-${index}`)
    const content = section?.querySelector<HTMLElement>('.song-content')
    if (!section || !content || !this._songDrawn(index)) return
    if (section.scrollTop > 0 && !getScrollToTopOnSwipe()) {
      this._scrollsWhenDrawn.set(section.id, section.scrollTop)
    }
    console.timeStamp(`drop ${index + 1}`)
    content.replaceChildren()
  }

  /**
   * Have the songs near song `index` (-1: the overview) drawn: that one at once, if it is not, as
   * it is about to be seen, and the ones it will swipe to one to a frame after it, nearest first,
   * so that no frame has to draw more than a song; and the ones far from it taken away, the furthest
   * first, one a frame after those (`_keepRadius`: more than are drawn ahead, so that going back and
   * forth does not draw a song again and again; one shown as its lead sheet is kept `SHEET_KEEP_EXTRA`
   * further, as it is engraved again at a cost). What the last call left to do is dropped: the person has gone somewhere else.
   * None of it while the page is being scrolled (`_rowScrolling`).
   */
  _drawAround(index: number): Promise<void> {
    // (a page that has been left draws nothing: its elements are gone, or going)
    if (this._disposed) return Promise.resolve()
    this._showNear(index)
    const todo = songsToDraw(index, this.songs.length, this._window().ahead).filter(
      wanted => !this._songDrawn(wanted)
    )
    const urgent = todo[0] === index ? todo.shift() : undefined
    const drawn = this.songs.map((_, place) => place).filter(place => this._songDrawn(place))
    this._drawQueue = todo
    const keep = this._keepRadius ?? this._window().keep
    // (a song shown as its lead sheet is kept further out: it is engraved again when it is drawn again)
    this._dropQueue = songsToDrop(drawn, index, keep).filter(
      place => !this._melodyOn.has(place) || Math.abs(place - index) > keep + SHEET_KEEP_EXTRA
    )
    // Give the overview its first paint before drawing neighbours. A move or disposal
    // cancels this frame just like any other queued draw.
    if (index === -1) {
      cancelAnimationFrame(this._drawFrame)
      clearTimeout(this._drawWait)
      this._drawFrame = requestAnimationFrame(() => this._drawNext())
    } else this._drawNext()
    return urgent === undefined ? Promise.resolve() : this._drawSong(urgent)
  }

  /** How far ahead songs are drawn and kept now: pinned in Preferences, or what the tuning has settled on */
  _window() {
    return windowLevel(getWindowSetting(), this._tuner.level)
  }

  /**
   * Mark the songs next to song `index` (-1: the overview) as the ones that are painted (`data-near`), the
   * others being hidden where the browser cannot skip them itself (`data-hide-far` on the row, `style.css`):
   * a song that is drawn and off the screen is otherwise composited and painted, which is what iOS 17
   * spends its time on as the later songs of a long setlist are swiped to. Done at once, before the
   * scroll, so the song being swiped to is never hidden.
   */
  _showNear(index: number): void {
    const near = new Set(songsToDraw(index, this.songs.length, NEAR_RADIUS))
    for (const [place] of this.songs.entries()) {
      this.root
        .querySelector<HTMLElement>(`#song-${place}`)
        ?.toggleAttribute('data-near', near.has(place))
    }
  }

  /** One thing from the queues a frame, once the page has stopped scrolling: the draws first, then the drops */
  _drawNext(): void {
    cancelAnimationFrame(this._drawFrame)
    clearTimeout(this._drawWait)
    if (this._drawQueue.length === 0 && this._dropQueue.length === 0) {
      this._lastDrawFrame = undefined
      return
    }
    // (a page that is moving is not changed: a swipe that is settling, or text that is being scrolled
    // to read, is not made to stutter by a song being made in it)
    const wait = this._scrollingUntil - performance.now()
    if (wait > 0) {
      this._lastDrawFrame = undefined
      this._drawWait = setTimeout(() => this._drawNext(), wait)
      return
    }
    // (dispose() cancels the frame and the wait, and _drawAround does not ask for one after it)
    this._drawFrame = requestAnimationFrame(now => {
      // (frames that come one after the other as songs are drawn: a long gap is the song just drawn being dear)
      if (this._lastDrawFrame !== undefined && !document.hidden && getWindowSetting() === 'auto') {
        this._tuner.observe(now - this._lastDrawFrame)
      }
      this._lastDrawFrame = now
      const next = this._drawQueue.shift()
      if (next !== undefined) void this._drawSong(next)
      else {
        const away = this._dropQueue.shift()
        if (away !== undefined) this._undrawSong(away)
      }
      this._drawNext()
    })
  }

  /** Something in the page scrolled: what is to be drawn or taken away waits until it has stopped for a moment */
  _rowScrolling(): void {
    this._scrollingUntil = performance.now() + SCROLL_SETTLE_MS
    if (this._drawQueue.length > 0 || this._dropQueue.length > 0) this._drawNext()
  }

  renderFullSetlist(songs: RuntimeSong[]) {
    const fragment = document.createDocumentFragment()

    // Create overview section rendered by Lit component
    // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
    const overview = document.createElement('div')
    overview.id = 'overview'
    overview.className = 'section'

    // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
    const songContentWrapper = document.createElement('div')
    songContentWrapper.className = 'song-content'

    songContentWrapper.appendChild(this.overview.create(songs))
    this._showSetlistTuning()
    this._showSetlistPitch()
    this.header.refreshSubheader()
    overview.appendChild(songContentWrapper)
    fragment.appendChild(overview)

    // A place in the row for every song, with the chart of those near the one in view
    songs.forEach((song, index) => {
      // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
      const songElement = document.createElement('div')
      songElement.classList.add('section')
      songElement.id = `song-${index}`
      // (its chart is put in when it is near the one in view: _drawAround)
      if (song.parsed) {
        // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
        const songContent = document.createElement('div')
        songContent.className = 'song-content'
        songElement.appendChild(songContent)
      }
      fragment.appendChild(songElement)
    })

    return fragment
  }

  /**
   * Put a section the user has left back to its top (if they prefer: "Start songs at the top"),
   * once it is out of sight so that it doesn't jump while it slides away. Not if they are back
   * on it by then.
   */
  _scrollToTopLater(sectionId: string | null | undefined) {
    if (!sectionId || !getScrollToTopOnSwipe()) return
    setTimeout(() => {
      if (this._disposed || this._lastVisibleSection === sectionId) return
      this.root
        .querySelector<HTMLElement>(`#${sectionId}`)
        ?.scrollTo({ top: 0, behavior: 'instant' })
    }, CONFIG.SCROLL_RESET_DELAY)
  }

  showOverview(instant = false) {
    this._scrollToTopLater(this._lastVisibleSection)
    // Update the last visible section to prevent observer from triggering
    this._lastVisibleSection = 'overview'

    this.scrollToSection('overview', -1, instant)
    // Update header with animation for programmatic navigation
    this.header.show(null, false)
    this.exitEditMode()

    // Dispatch song-change event with null to clear media player
    this.dispatchSongChange(null)
  }

  showSong(index: number, instant = false) {
    this._scrollToTopLater(this._lastVisibleSection)
    // Update the last visible section to prevent observer from triggering
    this._lastVisibleSection = `song-${index}`

    // Leaving overview edit mode when navigating into a song
    this.overview.setEditMode(false)

    this.scrollToSection(`song-${index}`, index, instant)
    void this.applyMelodyMode(index)
    // Update header with animation for programmatic navigation
    this.header.show(this.songs[index], false)
    this.exitEditMode()

    // Dispatch song-change event for media player
    if (this.songs[index]) {
      this.dispatchSongChange(this.songs[index])
    }
  }

  async exitEditMode() {
    if (isEditMode()) {
      this.header.leaveEditMode()

      // Update all sections to reflect non-edit mode
      this.sections.applyAll()
      this.annotations.refreshAll()

      // Keep where the annotations shared with everyone are, if the chart has changed under them
      await this.annotations.healShared()
      // Stamp the setlist as modified (each edit saved itself as it was made)
      await this.editSetlist(() => undefined)
    }
  }

  /** What printing takes from the page: the songs as they are shown now (docs/PRINTING.md) */
  _printHost(): PrintHost {
    return {
      songs: this.songs,
      setlistName: () => (this.currentSetlist ? setlistTitle(this.currentSetlist, 'short') : ''),
      melodyOf: song => this.melodyOf(song),
      structureOf: (song, asSheet) => this.structureOf(song, asSheet),
      shownAsSheet: song => this.isMelodyOn(song),
      sheetKey: (song, written) =>
        transposeKeyName(song.currentKey ?? written, this._pitchUpFor(song)),
      capo: song => (this._capoEnabled ? song.currentCapo || 0 : 0),
      tuning: () => this._tuningForDisplay(),
      pitch: song => this._pitchForDisplay(song),
      annotations: index => this.annotations.chartAnnotations(index),
      licence: async () => (await this._space()).ccliLicence ?? '',
      resolve: (songIndex, sectionIndex, section) =>
        this.sections.choiceFor(songIndex, sectionIndex, section),
    }
  }

  /** Print, in the share dialog, opens the choices, and the choices print. A received share has no share dialog: the header's button is for printing */
  _listenToPrint(signal: AbortSignal) {
    const dialog = this.root.querySelector<SetlistPrintDialog>('#setlist-print-dialog')
    if (!dialog) return
    // (the PDF the Worker made for what is chosen, until it is shared or what is chosen changes)
    let pdf: Blob | null = null
    const shareDialog = this.root.querySelector<SetlistShare>('#setlist-share')
    ;(shareDialog ?? this.root).addEventListener(
      shareDialog ? SetlistSharePrintEvent.type : HeaderShareClickEvent.type,
      () => {
        dialog.choices = []
        // (the installed app on an iPhone or iPad has no print window: the Worker makes a PDF to share)
        dialog.pdfApp = runningAsIosApp()
        pdf = null
        dialog.show()
        // (opened at once: which songs have a lead sheet is read from this device's copy)
        void printChoices(this._printHost()).then(choices => {
          dialog.choices = choices
        })
      },
      { signal }
    )
    dialog.addEventListener(
      PrintRequestEvent.type,
      event => {
        const { mode, contents, blackAndWhite, share, songs, useCapo, notSung, layout } =
          event as PrintRequestEvent
        const host = this._printHost()
        const options = {
          mode,
          blackAndWhite,
          layout,
          setlistName: host.setlistName(),
          resolve: host.resolve,
        }
        // (the second tap: the PDF is ready, and the share sheet has to be asked for by a tap of its own)
        if (dialog.pdfApp && share && pdf) {
          void sharePdf(pdf, options.setlistName || 'Setlist').catch(error => {
            console.error('[SetlistPage] Could not share the PDF:', error)
            toast(t('toast-print-failed'), { kind: 'error', details: errorMessage(error) })
          })
          return
        }
        dialog.busy = true
        void buildPrintSongs(host, mode, contents, { songs, useCapo, notSung })
          .then(async songs => {
            if (!dialog.pdfApp) {
              await printSongs(songs, options)
              dialog.close()
              return
            }
            pdf = await makePdf(songs, options)
            dialog.pdfReady = true
          })
          .catch(error => {
            console.error('[SetlistPage] Could not print:', error)
            toast(t(dialog.pdfApp ? 'toast-print-pdf-failed' : 'toast-print-failed'), {
              kind: 'error',
              details: errorMessage(error),
            })
          })
          .finally(() => {
            dialog.busy = false
          })
      },
      { signal }
    )
  }

  /**
   * Listen to the header and its controls, once, for as long as the page is shown: the buttons
   * (live, share, differs, edit mode, info), the song's settings, and the key and capo pickers.
   * What each shows is set as the setlist and the song change (the `_refresh...` methods).
   */
  _listenToControls() {
    const { signal } = this._abort
    const $ = <T extends HTMLElement>(selector: string) => this.root.querySelector<T>(selector)

    // A swipe or a wheel gesture takes over from a slide started by a key or the menu.
    const row = $('.song-container')
    const takeOver = () => {
      clearTimeout(this._programmaticScrollTimeout)
      this._isProgrammaticScroll = false
    }
    row?.addEventListener('pointerdown', takeOver, { signal, passive: true })
    row?.addEventListener('wheel', takeOver, { signal, passive: true })
    row?.addEventListener(StructureJumpEvent.type, event => this.#goToSection(event), { signal })
    row?.addEventListener(
      ReplaceDeletedSongEvent.type,
      ({ songIndex, uuid }) => void this.replaceDeletedSong(songIndex, uuid),
      { signal }
    )
    row?.addEventListener(
      ChooseReplacementEvent.type,
      ({ songIndex, songId }) => void this.chooseSongVersion(songIndex, songId),
      { signal }
    )

    $('#live-status')?.addEventListener(
      'click',
      () => {
        if (getLiveSyncCanLead() && this.currentSongIndex >= 0 && !this.header.leadToSong())
          toast(t('live-lead-failed'), { kind: 'error' })
      },
      { signal }
    )

    const shareDialog = $<SetlistShare>('#setlist-share')
    if (shareDialog) {
      this.root.addEventListener(
        HeaderShareClickEvent.type,
        () => {
          const setlist = this.currentSetlist
          if (!setlist) return
          // The page may have a newer copy of the setlist (after its details were edited)
          shareDialog.setlist = setlist
          shareDialog.songs = this.songs
          shareDialog.leader = ''
          shareDialog.show()
          // (opened at once: the leader's name, for the song list, is filled in when it is read)
          void this._database()
            .getAllPeople()
            .then(people => {
              shareDialog.leader = leaderName(people, setlist.leaderId, setlist.leaderName)
            })
        },
        { signal }
      )
      shareDialog.addEventListener(
        SetlistShareChangeEvent.type,
        () => this.header.refreshShareButton(),
        { signal }
      )
    }

    this._listenToPrint(signal)
    this._listenToHeader(signal)

    $<KeySelector>('#key-selector')?.addEventListener(
      KeyChangeEvent.type,
      event => void this.handleKeyChange(event.value),
      { signal }
    )
    $<CapoSelector>('#capo-selector')?.addEventListener(
      CapoChangeEvent.type,
      event => void this.handleCapoChange(event.value),
      { signal }
    )
    $<PitchSelector>('#pitch-selector')?.addEventListener(
      PitchChangeEvent.type,
      event => this.handlePitchChange(event.pitch),
      { signal }
    )
    // (the overview's bar, in edit mode)
    const setlistBar = $<SetlistBar>('#setlist-bar')
    setlistBar?.addEventListener(
      SetlistBarTuningEvent.type,
      event => this.changeSetlistTuning(event.tuning),
      { signal }
    )
    setlistBar?.addEventListener(
      SetlistBarPitchEvent.type,
      event => this.changeSetlistPitch(event.pitch),
      { signal }
    )
  }

  dispatchSongChange(song: RuntimeSong | null) {
    this._reportSong()
    // Dispatch custom event for media player to listen to
    const prefs = song ? getSongUserPrefs(song.songId, this._database().spaceId) : null
    const event = new SongChangeEvent(song, {
      doubleClick: prefs?.doubleClick,
      padSetId: prefs?.padSetId,
    })
    SongChangeEvent.latest = event
    document.dispatchEvent(event)
  }

  async showSongInfo(song: RuntimeSong) {
    const dialog = this.root.querySelector<SongInfoDialog>('#song-info-dialog')
    if (!dialog) return
    dialog.db = this._database()
    if (!this._rangeChangedHandler) {
      this._rangeChangedHandler = event => this.rangeChanged(event)
      dialog.addEventListener(SongRangeChangedEvent.type, this._rangeChangedHandler)
    }
    await dialog.show(song.songId, { title: song.title, uuid: song._canonicalSong?.uuid })
  }

  /**
   * A song's melody range was set in the info dialog: the setlist's songs of it are given the new
   * one, and the key picker shows it
   */
  rangeChanged(event: SongRangeChangedEvent): void {
    for (const song of this.songs.filter(song => song.songId === event.songId)) {
      if (event.value) song.parsed.metadata.x_chordless_range = event.value
      else delete song.parsed.metadata.x_chordless_range
    }
    this.header.showCurrentKey()
  }

  async showSetlistInfo() {
    const dialog = this.root.querySelector<SetlistInfoDialog>('#setlist-info-dialog')
    if (!dialog || !this.currentSetlist) return
    if (!this._setlistDetailsSaveHandler) {
      this._setlistDetailsSaveHandler = event => this.saveSetlistDetails(event.changes)
      dialog.addEventListener(SetlistInfoSaveEvent.type, this._setlistDetailsSaveHandler)
    }
    if (!this._setlistDeleteHandler) {
      this._setlistDeleteHandler = () => this.deleteSetlist()
      dialog.addEventListener(SetlistInfoDeleteEvent.type, this._setlistDeleteHandler)
    }
    if (!this._setlistMoveHandler) {
      this._setlistMoveHandler = event => this.moveSetlist(event.spaceId)
      dialog.addEventListener(SetlistInfoMoveEvent.type, this._setlistMoveHandler)
    }
    if (!this._identifyHandler) {
      this._identifyHandler = async event => {
        await identifyMe(this._database(), event.personId)
        await this._loadDialogPeople(dialog)
      }
      dialog.addEventListener(SetlistDetailsIdentifyEvent.type, this._identifyHandler)
    }
    // (who leads it, or what role this person has, may have changed since the page was shown)
    await this._settleControls(this.currentSetlist)
    dialog.readonly = this._readOnly || !this._mayControl
    dialog.readonlyReason =
      !this._readOnly && !this._mayControl ? await this._whoControlsNote() : ''
    dialog.beforeEdit = async () => (await this.askScope({ sharedOnly: true })) === 'everyone'
    await this._loadDialogPeople(dialog)
    await this._loadDialogActions(dialog, this.currentSetlist)
    await dialog.show(this.currentSetlist)
  }

  /**
   * Give the info dialog the people: to read, the people there are; to edit, those the space's
   * members and you would be as well, and who of them is you (or that the person should say)
   */
  async _loadDialogPeople(dialog: SetlistInfoDialog) {
    dialog.allowOtherLeader = !(await this._space()).team?.churchId
    if (dialog.readonly) {
      dialog.people = await this._database().getAllPeople()
      dialog.meId = null
      dialog.askWho = false
      return
    }
    const { people, me, askWho } = await getSpacePeople(this._database())
    dialog.people = people
    dialog.meId = me?.id ?? null
    dialog.askWho = askWho
  }

  /**
   * Tell the info dialog whether this setlist may be deleted (or moved, which deletes it from
   * here), and which other spaces on this device it could be moved to
   */
  async _loadDialogActions(dialog: SetlistInfoDialog, setlist: Setlist) {
    dialog.deleteBlocked = null
    dialog.moveTargets = []
    if (dialog.readonly) return
    const [space, spaces] = await Promise.all([this._space(), listSpaces()])
    const role = space.team?.role ?? null
    const leader = resolvePerson(dialog.people, setlist.leaderId)
    const leadsIt = Boolean(leader && dialog.meId && leader.id === dialog.meId)
    // (a setlist whose leader cannot be found is its creator's)
    const email = (await getSignedInUser())?.email
    const madeIt =
      !leader && Boolean(email) && normalizeEmail(setlist.createdBy) === normalizeEmail(email)
    const allowed = space.team?.churchId
      ? await this._decideControls(setlist)
      : mayChangeSetlist(role, leadsIt, madeIt)
    if (!allowed) {
      dialog.deleteBlocked = t('setlist-info-delete-blocked', { space: spaceTitle(space) })
      return
    }
    dialog.moveTargets = spaces
      .filter(
        other =>
          other.id !== space.id &&
          other.team?.role !== 'reader' &&
          !space.team?.churchId &&
          !other.team?.churchId
      )
      .map(other => ({ id: other.id, name: spaceTitle(other) }))
  }

  /**
   * Delete this setlist, after asking, and go home. A toast offers Undo for a while.
   */
  async deleteSetlist() {
    const setlist = this.currentSetlist
    if (!setlist) return
    const modal = this.root.querySelector<AppModal>('#delete-setlist-modal')
    const text = modal?.querySelector('#delete-setlist-text')
    if (text) {
      const space = await this._space()
      text.textContent = onChordless(space)
        ? t('confirm-setlist-delete-shared', { space: spaceTitle(space) })
        : t('confirm-setlist-delete-local')
    }
    if (!(await modal?.ask())) return
    const database = this._database()
    const spaceId = database.spaceId
    let removed: RemovedSetlist | undefined
    try {
      removed = await database.removeSetlist(setlist.id)
    } catch (error) {
      console.error('[SetlistInfo] Failed to delete the setlist:', error)
      toast(t('toast-setlist-delete-failed'), { kind: 'error', details: errorMessage(error) })
      return
    }
    // The section states and capos this device kept for it
    try {
      clearSetlistLocalState(setlist.id)
    } catch {
      // Storage may be unavailable; nothing else refers to it
    }
    this.root.querySelector<SetlistInfoDialog>('#setlist-info-dialog')?.close()
    await goTo(buildUrl({ name: 'home' }))
    if (removed) {
      const gone = removed
      toast(t('toast-setlist-deleted', { title: setlistTitle(setlist, 'short') }), {
        action: { label: t('action-undo'), run: () => void restoreSetlist(spaceId, gone) },
      })
    }
  }

  /**
   * Move this setlist to another space on this device, after asking: it is added there (with
   * the charts it uses, and its leader as a person of that space), then removed from this one
   * (the next sync removes it there). The other space sends it to its
   * own server when it next syncs.
   */
  async moveSetlist(spaceId: string) {
    const setlist = this.currentSetlist
    if (!setlist) return
    const [here, target] = await Promise.all([this._space(), getSpaceById(spaceId)])
    if (!target) return
    if (here.team?.churchId || target.team?.churchId) return
    const title = setlistTitle(setlist, 'short')
    const modal = this.root.querySelector<AppModal>('#move-setlist-modal')
    const text = modal?.querySelector('#move-setlist-text')
    if (text) {
      text.textContent = t('confirm-setlist-move-message', {
        title,
        from: here.name,
        to: target.name,
      })
    }
    if (!(await modal?.ask())) return
    try {
      const destination = await openSpace(target.id)
      try {
        const report = await transferSetlists(this._database(), destination, [setlist.id], 'move')
        if (report.setlistsAdded === 0) {
          toast(t('toast-setlist-move-exists', { title, space: target.name }))
          return
        }
      } finally {
        destination.db?.close()
      }
    } catch (error) {
      console.error('[SetlistInfo] Failed to move the setlist:', error)
      toast(t('toast-setlist-move-failed'), { kind: 'error', details: errorMessage(error) })
      return
    }
    this.root.querySelector<SetlistInfoDialog>('#setlist-info-dialog')?.close()
    await goTo(buildUrl({ name: 'home' }))
    toast(t('toast-setlist-moved', { title, space: target.name }))
  }

  /**
   * Change the setlist as it is stored now, and stamp it as modified. The page never saves its own
   * copy back (that would undo what a sync saved since it was loaded: docs/STATE.md); it takes the
   * stored setlist, once changed, as its copy. `change` may return NO_CHANGE (the stored setlist is not as
   * this page showed it) to change nothing.
   * @returns the setlist as stored, or undefined if it is gone or `change` said false
   */
  async editSetlist(change: (setlist: Setlist) => unknown): Promise<Setlist | undefined> {
    const id = this.currentSetlistId
    if (!id) return undefined
    const stored = await this._database().updateSetlist(id, draft => {
      if (change(draft) === NO_CHANGE) return NO_CHANGE
      draft.modifiedDate = new Date().toISOString()
    })
    if (stored && !this._disposed) this.currentSetlist = stored
    return stored
  }

  /**
   * Save edited setlist details (date, time, type, name, leader) from the info
   * dialog. On failure the dialog stays in edit mode with what was typed.
   */
  async saveSetlistDetails(changes: SetlistInfoSaveEvent['changes']) {
    const dialog = this.root.querySelector<SetlistInfoDialog>('#setlist-info-dialog')
    if (!this.currentSetlist) return
    let setlist: Setlist | undefined
    try {
      const { leaderId, ...fields } = await settleLeader(this._database(), changes)
      setlist = await this.editSetlist(stored => {
        Object.assign(stored, fields)
        // (a leader chosen replaces one named in words: never both, or the server refuses the setlist. With none
        // chosen the name stays, as the form has no choice for it)
        if (leaderId) {
          stored.leaderId = leaderId
          delete stored.leaderName
        } else delete stored.leaderId
      })
    } catch (error) {
      console.error('[SetlistInfo] Failed to save setlist details:', error)
      toast(t('toast-setlist-details-failed'), {
        kind: 'error',
        details: errorMessage(error),
      })
      return
    }
    // (the setlist is gone)
    if (!setlist) return

    const song = this.currentSongIndex >= 0 ? this.songs[this.currentSongIndex] : null
    this.header.show(song, true)
    // The menu's heading and the window's title say the setlist's date and name
    this.updateNavigationMenu()
    // (a leader typed in with "Other…" is a person made by this save)
    if (dialog) await this._loadDialogPeople(dialog)
    await dialog?.show(setlist)
  }

  scrollToSection(sectionId: string, newIndex: number, instant = false) {
    const section = this.root.querySelector<HTMLElement>(`#${sectionId}`)
    const container = this.root.querySelector<HTMLElement>('.song-container')

    if (!section || !container) return

    // The song is drawn before it is scrolled to, so no frame shows it empty
    void this._drawAround(newIndex)

    // A newer move, including an instant jump, supersedes the previous slide.
    clearTimeout(this._programmaticScrollTimeout)
    this._isProgrammaticScroll = true

    // Scroll the container to bring the section into view
    const scrollLeft = section.offsetLeft

    // (a neighbour is slid to; anything further is jumped to, as sliding would draw every song it passes)
    if (instant || isJump(container.scrollLeft, scrollLeft, container.clientWidth)) {
      // Jump immediately without animation
      container.scrollTo({ left: scrollLeft, behavior: 'instant' })
      // Re-enable observer immediately for instant scrolls
      this._isProgrammaticScroll = false
    } else {
      // Smooth scroll animation
      container.scrollTo({
        left: scrollLeft,
        behavior: 'smooth',
      })

      // Smooth scrolling typically takes 300–500ms. The browser can interrupt
      // it (e.g. while restoring focus after a dialog). The observer ignored
      // the move, so finish it before handing the row back to the observer.
      this._programmaticScrollTimeout = setTimeout(() => {
        if (
          container.contains(section) &&
          Math.abs(container.scrollLeft - section.offsetLeft) > 1
        ) {
          container.scrollTo({ left: section.offsetLeft, behavior: 'instant' })
        }
        this._isProgrammaticScroll = false
      }, 600)
    }

    // Note: currentSongIndex is now automatically tracked by Intersection Observer
    // but we set it here for immediate feedback before observer fires
    this.currentSongIndex = newIndex
  }

  setupSectionObserver() {
    // Clean up existing observer if any
    if (this.sectionObserver) {
      this.sectionObserver.disconnect()
    }

    const container = this.root.querySelector<HTMLElement>('.song-container')
    if (!container) return

    // (_lastVisibleSection, the section shown so far, is kept: the observer's first report is of
    // that section, and taking it for a scroll would write the song to the URL, over wherever the
    // router has gone since, as with back, back)

    // Observer watches which section is currently in view
    this.sectionObserver = new IntersectionObserver(
      entries => {
        // Skip if this is a programmatic scroll, or the page has gone
        if (this._isProgrammaticScroll || this._disposed) return

        // Find the most visible entry
        let mostVisible: IntersectionObserverEntry | null = null
        let maxRatio = 0

        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > maxRatio) {
            maxRatio = entry.intersectionRatio
            mostVisible = entry
          }
        }

        // Only update if we found a visible section and it's different from last time
        if (mostVisible && mostVisible.intersectionRatio > CONFIG.VISIBILITY_THRESHOLD) {
          const sectionId = mostVisible.target.id

          // Skip if this is the same section we just updated
          if (sectionId === this._lastVisibleSection) return

          this._scrollToTopLater(this._lastVisibleSection)
          this._lastVisibleSection = sectionId

          // (a swipe, not a move the page made: the first is checked, as it is where the row was seen split)
          if (!this._swipeChecked) {
            this._swipeChecked = true
            this._layout?.checkSoon('swipe')
          }

          if (sectionId === 'overview') {
            this.currentSongIndex = -1
            void this._drawAround(-1)
            this.header.show(null, false) // animate=true for smooth transition
            this.dispatchSongChange(null)
            this._replaceHistoryForOverview()
          } else if (sectionId.startsWith('song-')) {
            const index = parseInt(sectionId.split('-')[1], 10)
            if (index >= 0 && index < this.songs.length) {
              this.overview.setEditMode(false)
              this.currentSongIndex = index
              void this._drawAround(index)
              this.header.show(this.songs[index], false) // animate=true for smooth transition
              this.dispatchSongChange(this.songs[index])
              this._replaceHistoryForSong(index)
            }
          }
        }
      },
      {
        root: container,
        threshold: [0, 0.5, 1], // Trigger at 0%, 50%, and 100% visibility
        rootMargin: '0px',
      }
    )

    // Observe all sections (overview + all songs)
    this.root.querySelectorAll<HTMLElement>('.section').forEach(section => {
      this.sectionObserver?.observe(section)
    })
  }

  /** Load this setlist's section states and capos, as this device kept them (local-state.ts) */
  loadState() {
    const { sectionState, capoValues } = loadSetlistLocalState(
      this.currentSetlistId,
      this.songs.map(song => song._setlistEntry)
    )
    this.sections.states = sectionState
    this._tuning = loadSetlistTuning(this.currentSetlistId)
    this._pitch = loadSetlistPitch(this.currentSetlistId)
    const pitches = loadSongPitches(
      this.currentSetlistId,
      this.songs.map(song => song._setlistEntry)
    )
    this.songs.forEach((song, index) => {
      song.currentPitch = pitches[index] ?? null
    })
    if (this._capoEnabled) {
      for (const [songIndex, capo] of Object.entries(capoValues)) {
        const song = this.songs[Number(songIndex)]
        if (song) song.currentCapo = normalizeCapo(capo)
      }
    }
  }

  /** How the guitar is tuned now: the setlist's, or the device's, when the capo and tuning controls are on */
  effectiveTuning(): Tuning {
    return this._capoEnabled ? (this._tuning ?? getTuningPreference()) : 0
  }

  /** A tuning was chosen for this setlist (null: the device's again): kept on this device */
  changeSetlistTuning(tuning: Tuning | null) {
    this._tuning = tuning
    saveSetlistTuning(
      this.currentSetlistId,
      tuning,
      this.songs.map(song => song._setlistEntry)
    )
    this._applyTuning()
  }

  /** Show the tuning: on the overview and in its bar, in each song's chords, and in the song's header */
  _applyTuning() {
    this._showSetlistTuning()
    for (const display of this.root.querySelectorAll<SongDisplay>('song-display')) {
      display.tuning = this._tuningForDisplay()
    }
    this.header.showTuning()
  }

  /** The instrument pitch a song has now, and the one it follows (the setlist's, or the device's), as the header shows them */
  pitchOf(song: RuntimeSong | null): { own: PitchId | null; followed: PitchId; shown: PitchId } {
    const followed = this._pitch ?? getPitchPreference()
    const own = song?.currentPitch ?? null
    return { own, followed, shown: own ?? followed }
  }

  /** What a song's chords are given for the instrument pitch: the song's or the setlist's, nothing for the device's, concert pitch with the controls off */
  _pitchForDisplay(song: RuntimeSong | undefined): PitchId | null {
    return this._pitchEnabled ? (song?.currentPitch ?? this._pitch) : 'concert'
  }

  /** An instrument pitch was chosen for this setlist (null: the device's again): kept on this device */
  changeSetlistPitch(pitch: PitchId | null) {
    this._pitch = pitch
    saveSetlistPitch(
      this.currentSetlistId,
      pitch,
      this.songs.map(song => song._setlistEntry)
    )
    this._applyPitch()
  }

  /** An instrument pitch was chosen for the song being viewed (null: its setlist's again): kept on this device */
  handlePitchChange(pitch: PitchId | null) {
    if (!this._pitchEnabled || this.currentSongIndex < 0) return
    const song = this.songs[this.currentSongIndex]
    if (!song || song.currentPitch === pitch) return
    song.currentPitch = pitch
    saveSongPitch(
      this.currentSetlistId,
      song._setlistEntry,
      pitch,
      this.songs.map(each => each._setlistEntry)
    )
    this._applyPitch()
  }

  /** The pitch controls were turned on or off */
  _handlePitchControlsChange() {
    this._pitchEnabled = getPitchControlsPreference()
    this._applyPitch()
  }

  /** Show the instrument pitch: in the overview's row, in each song's chords, and in the song's header */
  _applyPitch() {
    this._showSetlistPitch()
    for (const display of this.root.querySelectorAll<SongDisplay>('song-display')) {
      display.pitch = this._pitchForDisplay(this.songs[display.songIndex])
    }
    this.header.showPitch()
    // (a song shown as its lead sheet is engraved again at the new pitch)
    // (one that is not drawn is engraved when it is: not now, which would draw it)
    for (const index of this._melodyOn) if (this._songDrawn(index)) void this.applyMelodyMode(index)
  }

  /** Tell the overview (which says a pitch that is not the usual) and its bar (where it is changed) the setlist's instrument pitch */
  _showSetlistPitch() {
    const shown = {
      showPitch: this._pitchEnabled,
      pitch: this._pitch,
      devicePitch: getPitchPreference(),
    }
    if (this.overview.component) Object.assign(this.overview.component, shown)
    const bar = this.root.querySelector<SetlistBar>('#setlist-bar')
    if (bar) Object.assign(bar, shown)
  }

  /** The same for the guitar's tuning, where the capo and tuning controls are on */
  _showSetlistTuning() {
    const shown = {
      showTuning: this._capoEnabled,
      tuning: this._tuning,
      deviceTuning: getTuningPreference(),
    }
    if (this.overview.component) Object.assign(this.overview.component, shown)
    const bar = this.root.querySelector<SetlistBar>('#setlist-bar')
    if (bar) Object.assign(bar, shown)
  }

  /** What a song's chords are given for the tuning: the setlist's, nothing for the device's, standard with no guitar controls */
  _tuningForDisplay(): Tuning | null {
    return this._capoEnabled ? this._tuning : 0
  }

  /** Keep the section states and capos on this device (see loadState) */
  saveState() {
    // (a section shown another way may change how the whole song is: the bar says so)
    this.header.showDisplay()
    const capoValues: Record<number, number> = {}
    if (this._capoEnabled) {
      this.songs.forEach((song, index) => {
        if (song.currentCapo !== undefined && song.currentCapo !== 0) {
          capoValues[index] = song.currentCapo
        }
      })
    }
    saveSetlistLocalState(
      this.currentSetlistId,
      { sectionState: this.sections.states, capoValues },
      this.songs.map(song => song._setlistEntry)
    )
  }

  /** The model that saves a song's changes in this setlist (loaded when first needed) */
  async _songModel(song: RuntimeSong) {
    const { createSetlistSongModel } = await import('./song-model-factory.ts')
    return createSetlistSongModel(
      song,
      song._setlistEntry,
      song._canonicalSong,
      this.currentSetlistId as string,
      this._database(),
      this._database().spaceId
    )
  }

  /** The header's edit mode and info buttons, its expanding, and the song's settings (with how it is shown) */
  _listenToHeader(signal: AbortSignal) {
    const appHeader = this.root.querySelector<AppHeader>('#app-header')
    if (!appHeader) return

    // Listen to the edit-mode-toggle event from app-header
    appHeader.addEventListener(
      EditModeToggleEvent.type,
      () => {
        // Nothing to ask, whoever leads the setlist: much of edit mode is for oneself, and a change to what everyone has
        // asks as it is made (`_agreeToChange`)

        // Check if we're on overview or song view
        if (this.currentSongIndex < 0) {
          // We're on overview - toggle overview edit mode
          this.overview.toggleEditMode()
          return
        }

        // We're on song view - handle song edit mode
        if (!isEditMode()) {
          editModeEntered()
          enterEditMode(this.root, appHeader, {
            capoEnabled: this._capoEnabled,
            pitchEnabled: this._pitchEnabled,
            keyEditable: this.mayChangeSong(this.songs[this.currentSongIndex]),
          })
          // Update all sections based on edit mode
          this.sections.applyAll()
          this.annotations.refreshAll()
        } else {
          // (each edit saved itself as it was made: this stamps the setlist as modified)
          leaveEditMode(this.root, appHeader, async () => {
            await this.annotations.healShared()
            await this.editSetlist(() => undefined)
          })
          // Refresh song sections immediately so their controls begin fading out in sync
          this.sections.applyAll()
          this.annotations.refreshAll()
        }
      },
      { signal }
    )

    // Listen to info button clicks
    appHeader.addEventListener(
      HeaderInfoClickEvent.type,
      () => {
        if (this.header.songForInfo) {
          this.showSongInfo(this.header.songForInfo)
        } else {
          this.showSetlistInfo()
        }
      },
      { signal }
    )

    // Setup song settings popover
    const musicalMetadata = this.root.querySelector<MusicalMetadataDisplay>('#musical-metadata')
    const songSettingsPopover =
      this.root.querySelector<SongSettingsPopover>('#song-settings-popover')
    if (musicalMetadata && songSettingsPopover) {
      // Set the trigger button for positioning
      songSettingsPopover.setTriggerButton(musicalMetadata)

      // Listen to musical metadata clicks (only works in edit mode)
      musicalMetadata.addEventListener(
        SongSettingsClickEvent.type,
        () => songSettingsPopover.toggle(),
        { signal }
      )

      songSettingsPopover.addEventListener(
        BpmChangeEvent.type,
        event => void this.handleBPMChange(event.value),
        { signal }
      )

      // The bar under the header, in edit mode: each person's pads and how they show the song, and a leader's structure
      const bar = this.root.querySelector<SongBar>('#song-bar')
      bar?.addEventListener(
        PadSetChoiceEvent.type,
        event => this.saveSongMediaPref('padSetId', event.value),
        { signal }
      )
      bar?.addEventListener(
        SongBarStructureEvent.type,
        () => void this.chooseSongStructure(this.currentSongIndex),
        { signal }
      )
      bar?.addEventListener(
        SongBarVersionEvent.type,
        () => void this.chooseSongVersion(this.currentSongIndex),
        { signal }
      )

      // How the whole song is shown: its lyrics, its chords, both, or its lead sheet
      bar?.addEventListener(
        SongDisplayChangeEvent.type,
        async event => {
          const index = this.currentSongIndex
          if (index < 0) return
          if (event.display === 'sheet') await this.setMelodyMode(index, true)
          else {
            if (this._melodyOn.has(index)) await this.setMelodyMode(index, false)
            this.sections.setSongDisplay(index, event.display)
          }
          this.header.showDisplay()
        },
        { signal }
      )

      songSettingsPopover.addEventListener(
        SongResetClickEvent.type,
        async () => {
          // Close the settings first, so the question is the only thing showing
          songSettingsPopover.close()
          const modal = this.root.querySelector<AppModal>('#reset-confirm-modal')
          if (modal) {
            const confirmed = await modal.ask()
            if (confirmed) {
              await this.resetCurrentSong()
            }
          }
        },
        { signal }
      )
    }
  }

  /** Remember this user's choice for the current song, and tell the media player */
  saveSongMediaPref(name: 'doubleClick' | 'padSetId', value: boolean | string | undefined) {
    const song = this.currentSongIndex >= 0 ? this.songs[this.currentSongIndex] : null
    if (!song) return
    if (name === 'doubleClick') {
      setSongUserPref(song.songId, this._database().spaceId, name, value as boolean)
    } else {
      setSongUserPref(song.songId, this._database().spaceId, name, value as string)
    }
    this.header.showSongSettings()
    this.dispatchSongChange(song)
  }

  /**
   * Save a change to a song's settings (through its SongModel), show the new value in the
   * header's metadata, and bring the settings popover up to date
   */
  async _saveSongSetting(
    song: RuntimeSong,
    change: (model: Awaited<ReturnType<SetlistPage['_songModel']>>) => void,
    shown: Partial<Pick<MusicalMetadataDisplay, 'keyValue' | 'capoValue' | 'bpm'>>
  ) {
    const model = await this._songModel(song)
    change(model)
    await model.save()
    this.header.showMetadata(shown)
    this.header.showSongSettings()
  }

  /** Tell the media player which song is current now (its tempo, time or key may have changed) */
  _tellMediaPlayer() {
    const song = this.songs[this.currentSongIndex]
    if (song) this.dispatchSongChange(song)
  }

  async handleBPMChange(newValue: number) {
    if (this.currentSongIndex < 0) return
    if (this.songs[this.currentSongIndex]?.currentBPM === newValue) return
    if (!(await this._agreeToChangeShown())) return

    const song = this.songs[this.currentSongIndex]
    song.currentBPM = newValue
    await this._saveSongSetting(song, model => model.setTempo(newValue), { bpm: newValue })
    this.overview.refreshSongs()
    this._tellMediaPlayer()
  }

  async handleCapoChange(newValue: unknown) {
    if (!this._capoEnabled || this.currentSongIndex < 0) return
    const normalized = normalizeCapo(newValue)
    const song = this.songs[this.currentSongIndex]
    if (!song || song.currentCapo === normalized) return

    song.currentCapo = normalized
    const index = this.currentSongIndex
    await this._saveSongSetting(song, model => model.setCapo(normalized), {
      capoValue: normalized,
    })
    this.header.showCapo(normalized, song.currentKey)
    this._updateSongDisplayCapo(index, normalized)
  }

  async handleKeyChange(newKey: string) {
    if (!newKey || this.currentSongIndex < 0) return

    if (!(await this._agreeToChangeShown())) return
    const song = this.songs[this.currentSongIndex]
    song.currentKey = newKey
    const index = this.currentSongIndex
    songTransposed()
    await this._saveSongSetting(song, model => model.setKey(newKey), { keyValue: newKey })

    // Re-render the song with transposition
    await this.reRenderSong(index)
    this.header.showKey(newKey)
    this._tellMediaPlayer()

    // Ensure the pad for this key is cached for upcoming playback
    preloadPadKey(newKey)
  }

  async resetCurrentSong() {
    if (this.currentSongIndex < 0 || this.currentSongIndex >= this.songs.length) {
      console.warn('[resetCurrentSong] Invalid song index, returning')
      return
    }

    // Its key and tempo are everyone's: someone else's setlist has them put back only if that is meant, and the rest is one's own
    const own = this.songs[this.currentSongIndex]._setlistEntry.local
    const scope = own ? 'everyone' : await this.askScope()
    const song = this.songs[this.currentSongIndex]
    if (!scope || !song) return
    const shared = scope === 'everyone'

    const originalKey = song.originalKey

    // Put the tempo back to the song's own, the library song's or else its chart's, and save it
    // (the setlist's tempo is for those who may change it). Not
    // song.metadata.tempo: once the song has been drawn again, that is the setlist's tempo.
    const originalBPM =
      (await this._songModel(song)).getOriginalTempo() ||
      parseTempoMetadata(this.parser.parse(song.sourceText).metadata.tempo).bpm
    if (shared && originalBPM) await this.handleBPMChange(originalBPM)

    // Reset capo to 0 (using handleCapoChange to update all displays)
    if (this._capoEnabled && song.currentCapo !== 0) {
      await this.handleCapoChange(0)
    }

    // Reset all section states for this song
    if (this.sections.states[this.currentSongIndex]) {
      delete this.sections.states[this.currentSongIndex]
    }

    // Reapply section states (all back to default)
    this.sections.applyAll()

    // The song's own instrument pitch goes too (back to the setlist's)
    if (song.currentPitch !== null) this.handlePitchChange(null)

    // Reset key last - this will handle re-rendering and updating all displays (the key is for those
    // who control the setlist to change)
    if (shared && originalKey && song.currentKey !== originalKey) {
      await this.handleKeyChange(originalKey)
    } else if (originalKey) {
      // Key is already correct (or not theirs to put back), just update displays
      this.header.showMetadata({ keyValue: song.currentKey })
    } else {
      console.warn('[resetCurrentSong] No original key found in metadata!')
    }

    // Show the tempo (the key reset does not), in the settings too, and tell the media player so
    // the click follows
    this.header.showMetadata({ bpm: song.currentBPM || null })
    this.header.showSongSettings()
    this.dispatchSongChange(song)
    this.overview.refreshSongs()

    // Save state
    this.saveState()
  }

  /**
   * A song card was dragged to a new place in the overview: move the song, in the
   * setlist and on the page, and save it.
   */
  async moveSong(startIndex: number, newIndex: number) {
    const moving = this.currentSetlist?.songs[startIndex]
    if (!moving || (await this.askScope({ sharedOnly: true })) !== 'everyone') return

    // Reorder songs in the setlist, as it is stored
    const saved = await this.editSetlist(stored => {
      if (!sameSong(stored.songs[startIndex], moving)) return NO_CHANGE
      stored.songs.splice(newIndex, 0, ...stored.songs.splice(startIndex, 1))
      stored.songs.forEach((song, index) => {
        song.order = index
      })
    })
    if (!saved) {
      // It is not as this page showed it: show it as it is
      if (this.currentSetlistId) await this.renderSetlist(this.currentSetlistId)
      return
    }

    // Reorder runtime songs array
    const movedRuntimeSong = this.songs.splice(startIndex, 1)[0]
    this.songs.splice(newIndex, 0, movedRuntimeSong)
    // (a song shown as its melody sheet is still that song where it now is)
    this._melodyOn = new Set([...this._melodyOn].map(afterMove(startIndex, newIndex)))

    // What was set for each song (its sections shown, its capo) goes with it
    this.sections.states = renumberSongs(this.sections.states, afterMove(startIndex, newIndex))
    this.saveState()

    // Re-order song sections in the DOM to match new order
    const container = this._songContainer()

    // Get all song sections in their current DOM order
    const songSections = Array.from(
      this.root.querySelectorAll<HTMLElement>('.section[id^="song-"]')
    )

    // The section that was at startIndex moved to newIndex
    // We need to physically move that DOM section
    const sectionToMove = songSections[startIndex]

    if (sectionToMove) {
      // Remove the section from its current position
      sectionToMove.remove()

      // Get a fresh list of sections after removal
      const remainingSections = Array.from(
        this.root.querySelectorAll<HTMLElement>('.section[id^="song-"]')
      )

      // Insert before the section now at the new position (at the end when there is none)
      container.insertBefore(sectionToMove, remainingSections[newIndex] ?? null)

      // Now update all section IDs and data-song-index attributes to match new order
      const updatedSections = Array.from(
        this.root.querySelectorAll<HTMLElement>('.section[id^="song-"]')
      )
      const displays: SongDisplay[] = []
      updatedSections.forEach((section, index) => {
        section.id = `song-${index}`

        // The song display and its sections look songs up by their index
        for (const display of section.querySelectorAll<SongDisplay>('song-display')) {
          display.songIndex = index
          displays.push(display)
        }
      })
      this.songs.forEach((song, index) => {
        song.songIndex = index
      })
      await Promise.all(displays.map(display => display.updateComplete))

      // Re-apply section states with new indices
      this.sections.applyAll()
      // (the places have changed: where songs were scrolled to is by place)
      this._scrollsWhenDrawn.clear()
      // (the songs near the one in view are others now)
      void this._drawAround(this.currentSongIndex)
    }

    this.overview.refreshSongs()
  }

  /**
   * Re-render a song after key change or text edits
   */
  async reRenderSong(songIndex: number) {
    if (songIndex < 0 || songIndex >= this.songs.length) return

    const song = this.songs[songIndex]
    const songEntry = this.currentSetlist?.songs[songIndex]
    if (!songEntry) return

    // Re-parse from source
    const minor = getNashvilleMinor()
    const parsed = this.parser.parse(song.sourceText, minor)

    // Apply transposition if targetKey is set
    const targetKey = songEntry.key
    if (targetKey && targetKey !== song.originalKey) {
      transposeSong(parsed, song.originalKey, targetKey, minor)
      parsed.metadata.key = targetKey
    }

    // Apply BPM override
    const bpmOverride = songEntry.tempo
    if (bpmOverride) {
      parsed.metadata.tempo = bpmOverride
    }

    // Normalize tempo + signature so media player gets consistent payloads
    const parsedTempoInfo = parseTempoMetadata(parsed.metadata.tempo ?? song.metadata?.tempo)
    const currentBPM = parsedTempoInfo.bpm ?? song.currentBPM ?? null
    let tempoNote = parsedTempoInfo.tempoNote ?? song.metadata?.tempoNote ?? '1/4'
    const timeSignature = parsed.metadata.time || song.metadata?.timeSignature || null

    if (timeSignature && tempoNote === '1/4') {
      const [, denominator] = timeSignature.split('/').map(s => s.trim())
      if (denominator) {
        tempoNote = `1/${denominator}`
      }
    }

    // Update runtime song object
    song.parsed = parsed
    song.songIndex = songIndex
    song.metadata = {
      ...parsed.metadata,
      tempo: currentBPM,
      tempoNote,
      timeSignature,
    }
    song.currentKey = parsed.metadata.key
    song.currentBPM = currentBPM
    this.overview.refreshSongs()

    // Update DOM (a song not drawn yet is drawn with the new text when it is: nothing to draw again)
    const drawn = this._songDrawn(songIndex)
    const songSection = this.root.querySelector<HTMLElement>(`#song-${songIndex}`)
    if (songSection && drawn) {
      const songContent = songSection.querySelector<HTMLElement>('.song-content')
      if (songContent) {
        // (a song shown as its lead sheet keeps it through being drawn again, in place of the lyrics:
        // the sheet is made again for the new key when it is ready)
        const sheet = this._melodyOn.has(songIndex) ? shownSheet(songContent) : null
        songContent.textContent = ''
        const songDisplay = this._makeSongDisplay(song, songIndex)
        songContent.appendChild(songDisplay)
        if (sheet) keepSheet(songContent, songDisplay, sheet)

        // Wait for Lit to render the shadow DOM contents
        await songDisplay.updateComplete
      }

      // Section states are now loaded from setlist_local, not from setlist modifications
      // No need to re-apply them here during re-render

      // Wait for song-section elements to be ready before initializing
      await customElements.whenDefined('song-section')
      this.sections.applyAll(songSection)
    }

    // The melody sheet, if the song is shown as one, is made again with the lyrics
    if (drawn) await this.applyMelodyMode(songIndex)

    // Update header
    if (this.currentSongIndex === songIndex) {
      this.header.show(song)
    }
  }

  // ==================== Melody ====================

  _setMelodyOn(index: number, on: boolean | undefined): void {
    if (index < 0) return
    if (on) this._melodyOn.add(index)
    else this._melodyOn.delete(index)
  }

  /** Whether a song is shown as its melody sheet */
  songDisplay(songIndex: number) {
    return this.sections.songDisplay(songIndex)
  }

  isMelodyOn(song: RuntimeSong): boolean {
    return this._melodyOn.has(this.songs.indexOf(song))
  }

  /** The song's melody and the key it is written in, or null when it has none (docs/LEAD_SHEETS.md) */
  async melodyOf(song: RuntimeSong): Promise<{ melody: Score; key: string } | null> {
    return scoreWithKey(
      await this._database().getScore(song._setlistEntry.songUuid),
      song.originalKey
    )
  }

  /**
   * Show a song as its melody sheet, or as its lyrics again. It is the song's own: moving to
   * another song leaves this one as it is. The route follows (a replace, so back does not step
   * through each toggle), unless it is what asked.
   */
  async setMelodyMode(
    index: number,
    on: boolean,
    { fromRoute = false }: { fromRoute?: boolean } = {}
  ): Promise<void> {
    this._setMelodyOn(index, on)
    await this.applyMelodyMode(index)
    if (index !== this.currentSongIndex) return
    const song = this.songs[index]
    // (a song with no melody stays in its lyrics, whatever asked)
    const shown = this._melodyOn.has(index)
    if (song) await this.header.showScore(song)
    if (!fromRoute || shown !== on) this.navigateTo(index, { replace: true })
  }

  /** Make the song's section show what its mode says: the lyrics, or the melody sheet in the song's key */
  async applyMelodyMode(index: number): Promise<void> {
    const song = this.songs[index]
    // (drawing it does this too)
    if (song?.parsed && !this._songDrawn(index)) return this._drawSong(index)
    const content = this.root.querySelector<HTMLElement>(`#song-${index} .song-content`)
    if (!song || !content) return
    const melody = await this.melodyOf(song)
    attachCues(content, melody)
    // (a song with no melody stays in its lyrics)
    if (!melody) this._setMelodyOn(index, false)
    const found = this._melodyOn.has(index) ? melody : null
    // (a horn player reads the notes at their pitch too: docs/PERSONAL_LAYER.md)
    await showScore(
      content,
      found && {
        ...found,
        songKey: transposeKeyName(song.currentKey ?? found.key, this._pitchUpFor(song)),
      }
    )
    this.#showStructure(index)
  }

  /** How far up the instrument pitch moves the notes of a song's lead sheet: the song's, the setlist's or the device's, none with the controls off */
  _pitchUpFor(song: RuntimeSong): number {
    return this._pitchEnabled ? pitchSemitones(this.pitchOf(song).shown) : 0
  }

  _updateSongDisplayCapo(songIndex: number, capoValue: unknown) {
    if (songIndex < 0) return
    const normalized = this._capoEnabled ? normalizeCapo(capoValue) : 0
    const songSection = this.root.querySelector<HTMLElement>(`#song-${songIndex}`)
    const songDisplay = songSection?.querySelector('song-display')
    if (songDisplay) {
      songDisplay.capo = normalized
    }
  }

  /** A write to this page's setlist that it did not make (a sync's, or another tab's) is followed (see applyChangedSetlist) */
  setupChangedSetlists() {
    window.addEventListener(
      DataChangeEvent.type,
      ({ change }) => {
        const id = this.currentSetlistId
        if (!id || change.spaceId !== this._database().spaceId) return
        if ((change.origin === 'sync' || change.remote) && touches(change, 'setlist', id)) {
          void this.applyChangedSetlist()
        }
      },
      { signal: this._abort.signal }
    )
    // (what the person keeps for this setlist, their own annotations among it, came from another of their devices)
    window.addEventListener(
      SetlistStateTakenEvent.type,
      ({ setlistId }) => {
        if (setlistId === this.currentSetlistId) void this.showTakenState(setlistId)
      },
      { signal: this._abort.signal }
    )
  }

  /** Draw the setlist again with the state that was taken for it, staying on the song being viewed */
  async showTakenState(id: string) {
    const viewing = this.songs[this.currentSongIndex]?._setlistEntry.songId
    await this.renderSetlist(id, -1, viewing)
    /* v8 ignore next -- the view can be left while it is drawn: the guard every draw here has */
    if (this._disposed) return
    // (none, from the overview: it stays there)
    this.navigateTo(
      this.songs.findIndex(song => song._setlistEntry.songId === viewing),
      { replace: true }
    )
  }

  /**
   * A sync saved this page's setlist: show the new version, staying on the song being viewed and
   * saying what changed. The page works on its own copy of the setlist and saves that whole copy
   * when something changes, so a copy left as it was would overwrite what came in with the next
   * edit. Where this device's own edits and the server's were both made, the server's version won, as in any
   * pull. A late song is never held back, live or not.
   */
  async applyChangedSetlist() {
    const before = this.currentSetlist
    if (!before) return
    const id = before.id
    const latest = await this._database().getSetlist(id)
    // (the setlist can be gone, and the view with it)
    if (this._disposed || !latest) return
    // (who leads it may have changed)
    await this._settleControls(latest)
    const previousHash = setlistContentHash(before)
    if (setlistContentHash(latest) === previousHash) {
      // Nothing to show: only what sync keeps of the file changed, which later saves must carry
      this.currentSetlist = latest
      return
    }

    // (what this device set for each song is kept by song, so it follows the song to its new place)
    this.saveState()

    const titles = new Map(this.songs.map(song => [song._setlistEntry.songId, song.title]))
    // Only reuse the charts when restoring the previous keys accounts for the entire
    // change. Local additions are absent from the sync hash, so reload those as usual.
    const keys = latest.songs.flatMap((entry, i) => (entry.key !== before.songs[i]?.key ? [i] : []))
    if (
      keys.length &&
      latest.songs.length === this.songs.length &&
      !before.songs.some(entry => entry.local) &&
      !latest.songs.some(entry => entry.local) &&
      keys.every(i => latest.songs[i].key && this.songs[i].originalKey && !this.songs[i].missing) &&
      setlistContentHash({
        ...latest,
        songs: latest.songs.map((entry, i) => ({ ...entry, key: before.songs[i]?.key })),
      }) === previousHash
    ) {
      this.currentSetlist = latest
      this.songs.forEach((song, i) => {
        song._setlistEntry = latest.songs[i]
      })
      await Promise.all(keys.map(i => this.reRenderSong(i)))
      if (this._disposed) return
      if (keys.includes(this.currentSongIndex)) this._tellMediaPlayer()
    } else {
      const viewing = this.songs[this.currentSongIndex]?._setlistEntry.songId
      await this.renderSetlist(id, -1, viewing)
      if (this._disposed) return
      for (const song of this.songs) titles.set(song._setlistEntry.songId, song.title)
      // The song being viewed is where it now is in the setlist, or it is the overview
      const index = viewing
        ? this.songs.findIndex(song => song._setlistEntry.songId === viewing)
        : -1
      this.navigateTo(index, { replace: true })
    }

    const changes = describeSetlistChange(
      before,
      latest,
      entry => titles.get(entry.songId) ?? entry.songId
    )
    const title = setlistTitle(latest, 'short')
    toast(
      changes.length
        ? t('toast-setlist-updated-with', { title, changes: changes.join(', ') })
        : t('toast-setlist-updated', { title })
    )
  }

  /** Work out what the person may do to this setlist, and whether they are asked first (`_mayControl`, `_controls`) */
  async _settleControls(setlist: Setlist): Promise<void> {
    this._mayControl = await this._decideControls(setlist)
    this._controls =
      this._mayControl &&
      (this._agreedFor === setlist.id ||
        !isSomeoneElses(
          setlist,
          await this._space(),
          await this._database().getAllPeople(),
          await this._me()
        ))
  }

  /** Who is using the device, as far as who leads the setlist can be told from the people */
  async _me(): Promise<Me> {
    const user = await getSignedInUser()
    /* v8 ignore next -- signed in or not is one expression: the rule's own tests cover both */
    const email = user ? user.email : null
    return { email, chosenPersonId: chosenMeId(this._database().spaceId) }
  }

  /** Whether they may change the setlist for everyone, and have not yet said that they mean to */
  get _mustAsk(): boolean {
    return this._mayControl && !this._controls
  }

  /**
   * Before a change that could be for everyone, to a setlist someone else leads: ask who it is for. It is asked again each time
   * until the answer is "everyone", which holds for as long as the page is open.
   * @returns 'me' for anyone who may only change it for themselves, with no question; undefined if they closed the question
   */
  async askScope({ sharedOnly = false } = {}): Promise<EditScope | undefined> {
    const setlist = this.currentSetlist
    if (this._controls) return 'everyone'
    if (!this._mustAsk || !setlist) return 'me'
    const leader = leaderName(
      await this._database().getAllPeople(),
      setlist.leaderId,
      setlist.leaderName
    )
    const dialog = this.root.querySelector<EditScopeDialog>('#edit-scope-dialog')
    const scope = await dialog?.choose({ leader, sharedOnly })
    if (this._disposed) return undefined
    if (scope === 'everyone') {
      this._agreedFor = setlist.id
      this._controls = true
    }
    return scope
  }

  /**
   * Before a change that everyone would have to the song at `index` (its key, tempo, structure or version, or taking it out):
   * ask, if the setlist is someone else's. Nothing to ask of a song they added for themselves
   * @returns where the song is now (a sync can draw the setlist again while the question is open), or -1 if it is not to be changed
   */
  async _agreeToChange(index: number): Promise<number> {
    const song = this.songs[index]
    if (!song || !this.mayChangeSong(song)) return -1
    if (this._controls || song._setlistEntry.local) return index
    if ((await this.askScope({ sharedOnly: true })) !== 'everyone') return -1
    return this.#placeOf(song._setlistEntry)
  }

  /** Where the song of this entry is in the setlist now, or -1: a sync can have moved it, or taken it out, while a dialog was open */
  #placeOf(entry: SetlistEntry): number {
    return this.songs.findIndex(song => sameSong(song._setlistEntry, entry))
  }

  /** The same for the song being viewed, which must still be the one viewed (a leader can move everyone on meanwhile) */
  async _agreeToChangeShown(): Promise<boolean> {
    const index = await this._agreeToChange(this.currentSongIndex)
    return index >= 0 && index === this.currentSongIndex
  }

  /**
   * Whether the person using the device may change the setlist for everyone (docs/PERSONAL_LAYER.md, "Who controls a
   * setlist"): they may change its songs, order, keys, tempos and details for everyone, and share
   * annotations. Everyone else has what they keep for themselves, and what they added for themselves.
   * A setlist received by link is nobody's here, and nor is any in a space that does not sync back
   * (a team member who can only read): what they change would
   * never reach the leader's copy.
   */
  async _decideControls(setlist: Setlist): Promise<boolean> {
    if (this._readOnly) return false
    const space = await this._space()
    if (!syncsBack(space)) return false
    if (!space.team) return true
    return controlsSetlist(setlist, space, await this._database().getAllPeople(), await this._me())
  }

  /** Who can change this setlist, for those who cannot */
  async _whoControlsNote(): Promise<string> {
    const leader = resolvePerson(
      await this._database().getAllPeople(),
      this.currentSetlist?.leaderId
    )
    return leader ? t('setlist-only-leader', { leader: leader.name }) : t('setlist-only-its-leader')
  }

  /** Whether the person using the device may change this song's key, tempo and the rest: they may change the setlist, or the song is one they added for themselves */
  mayChangeSong(song: RuntimeSong | null | undefined): boolean {
    return this._mayControl || Boolean(song?._setlistEntry.local)
  }

  /** The media player's speed button remembers the choice for the song being viewed */
  setupDoubleClickToggle() {
    document.addEventListener(
      DoubleClickToggleEvent.type,
      e => this.saveSongMediaPref('doubleClick', e.value),
      { signal: this._abort.signal }
    )
  }

  setupKeyboardNavigation() {
    listenForNavigationKeys({
      root: this.root,
      signal: this._abort.signal,
      currentIndex: () => this.currentSongIndex,
      songCount: () => this.songs.length,
      goTo: index => this.navigateTo(index),
      scrollAmount: CONFIG.KEYBOARD_SCROLL_AMOUNT,
      onEscape: () => {
        if (!isEditMode()) return false
        this.root.querySelector<AppHeader>('#app-header')?.dispatchEvent(new EditModeToggleEvent())
        return true
      },
    })
  }

  setupNavigationMenu() {
    const navMenu = document.getElementById('nav-menu') as NavMenu | null

    if (!navMenu) return

    // The menu is the shell's, so these go with the abort signal when this page is disposed
    const { signal } = this._abort

    // Setup song click handler for setlist song navigation
    navMenu.addEventListener(
      MenuSongClickEvent.type,
      e => {
        const songIndex = e.index
        if (songIndex !== undefined && songIndex >= 0) {
          this.navigateTo(songIndex)
        }
      },
      { signal }
    )

    // Setup overview click handler for setlist navigation
    navMenu.addEventListener(MenuOverviewClickEvent.type, () => this.navigateTo(-1), { signal })

    this.updateNavigationMenu()
  }

  /** The menu lists the setlist's songs, and links to the overview from a song */
  updateNavigationMenu() {
    // The window's title (and the browser tab's) is the setlist's date, and its name if it has one
    if (this.currentSetlist) setPageTitle(setlistTitle(this.currentSetlist, 'short'))

    const navMenu = document.getElementById('nav-menu') as NavMenu | null
    if (!navMenu) return

    if (this.songs?.length > 0) {
      navMenu.songs = this.songs

      // Set setlist title (name if available, otherwise date and type)
      if (this.currentSetlist) {
        if (this.currentSetlist.name) {
          navMenu.setlistTitle = this.currentSetlist.name
        } else {
          const datePart = formatSetlistDate(this.currentSetlist.date, 'short')
          const typePart = this.currentSetlist.type ? ` - ${this.currentSetlist.type}` : ''
          navMenu.setlistTitle = datePart + typePart
        }
      }
    } else {
      navMenu.songs = []
      navMenu.setlistTitle = 'Setlist'
    }

    // When viewing a song, show Overview in the setlist section
    navMenu.showOverviewLink = this.currentSongIndex >= 0
  }

  async addSongToSetlist(song: SongWithContent) {
    try {
      const id = this.currentSetlistId
      if (!id) {
        console.error('No current setlist')
        return
      }

      // Create new song entry using new schema with explicit snapshot
      // Key and tempo are explicitly set from canonical song (snapshot in time)
      // (A library song has no top-level key or tempo: the chart's are in its metadata)
      const songCurrentKey = song.metadata?.key || song.parsed?.metadata?.key || null
      const songCurrentTempo = (song.metadata?.tempo || null) as number | null
      const space = await this._space()
      // A locally imported song has not entered the shared church library yet. Keep its entry
      // on this device until the library backend can give it a server version.
      const localSong = Boolean(
        space.team?.churchId && !(await this._database().getSong(song.uuid))?.version
      )

      // Preload pads for the song's current key in the background
      if (songCurrentKey) {
        preloadPadKey(songCurrentKey)
      }

      // Add to the setlist as it is stored (nothing is changed if this cannot be saved)
      const saved = await this.editSetlist(stored => {
        stored.songs.push({
          order: stored.songs.length,
          songId: song.id,
          songUuid: song.uuid,
          key: songCurrentKey, // Explicit snapshot of canonical key
          tempo: songCurrentTempo, // Explicit snapshot of canonical tempo
          notes: '',
          // (someone who does not control the setlist adds for themselves alone)
          ...(this._controls && !localSong ? {} : { local: true as const }),
        })
      })
      if (!saved) return

      this._addSongModal.close()

      // Reload the setlist to show the new song
      await this.renderSetlist(id)
    } catch (error) {
      console.error('Error adding song to setlist:', error)
      toast(t('toast-setlist-song-add-failed'), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => this.addSongToSetlist(song) },
      })
    }
  }

  /** Offer songs to add to the setlist (someone else's: once they have said who the song is for) */
  async addSong() {
    if (this._mustAsk && !(await this.askScope())) return
    this._addSongModal.open()
  }

  async showDeleteSongConfirmation(shownAt: number, song: RuntimeSong) {
    const index = await this._agreeToChange(shownAt)
    if (index < 0) return
    const text = this.root.querySelector<HTMLElement>('#delete-song-text')
    if (text) text.textContent = t('confirm-song-remove-message', { title: song.title })
    // ask() settles on confirm, cancel or close, leaving no listener behind: a
    // confirm handler left by a cancelled ask would delete a second song later
    if (await this.root.querySelector<AppModal>('#delete-song-modal')?.ask()) {
      await this.deleteSongFromSetlist(index)
    }
  }

  /**
   * Set, change or take away a song's structure in the setlist (docs/RECONCILE.md, "Structures"): a leader's choice, from the song's
   * structures in the library. Saved as any change to a song of the setlist
   */
  async chooseSongStructure(shownAt: number) {
    const shown = this.songs[shownAt]
    const dialog = this.root.querySelector<SongStructureDialog>('#song-structure-dialog')
    if (!shown || !dialog) return
    const chosen = await dialog.choose({
      title: shown.title,
      form: shown.form ?? null,
      ...(shown._setlistEntry.structure ? { structure: shown._setlistEntry.structure } : {}),
    })
    if (chosen === undefined) return
    const index = await this._agreeToChange(this.#placeOf(shown._setlistEntry))
    const song = this.songs[index]
    if (!song) return
    // (the setlist is not drawn again, so edit mode, and the song in view, stay: only the song's sections move)
    await this.#changeEntry(
      index,
      entry => {
        if (chosen) entry.structure = chosen
        else delete entry.structure
      },
      false
    )
    const saved = this.currentSetlist?.songs[index]
    if (!saved || !sameSong(saved, song._setlistEntry)) return
    song._setlistEntry = saved
    this.overview.refreshSongs()
    this.#showStructure(index)
    const section = this.root.querySelector<HTMLElement>(`#song-${index}`)
    const display = section?.querySelector('song-display')
    if (section && display) {
      display.order = sungOrderOf(song)
      await display.updateComplete
      this.sections.applyAll(section)
    }
    // (after its sections: the bar says whether they are all lyrics, or chords)
    if (this.currentSongIndex === index) this.header.showBar(song)
  }

  /**
   * Choose which version of a song the setlist plays (docs/SONG_VERSIONS.md): for whoever may change the song. The song is drawn again
   * where it is, so edit mode, and the song in view, stay; and it can be undone. `songId` is the song to choose from, where the setlist's own
   * was deleted and came again as another
   */
  async chooseSongVersion(index: number, songId = this.songs[index]?.songId) {
    const song = this.songs[index]
    const dialog = this.root.querySelector<SongVersionDialog>('#song-version-dialog')
    if (!song || !dialog || !this.mayChangeSong(song)) return
    const { _setlistEntry: entry } = song
    const db = this._database()
    // (an older entry names the song alone: the version shown for it is the one it plays)
    const playing = song._canonicalSong?.uuid ?? entry.songUuid
    try {
      const versions = await getLibrarySongs(db, {
        withLastUsage: true,
        allVariants: true,
        songId,
      })
      const [choice] = findSongs(versions)
      if (!choice) return
      const chosen = await dialog.choose(choice, db, { playing })
      if (!chosen || chosen.uuid === playing) return
      await this.#playInstead(song, chosen.uuid)
    } catch (error) {
      this.#versionFailed(error, () => this.chooseSongVersion(this.songs.indexOf(song), songId))
    }
  }

  /** Play what the library has in place of a song that was deleted from it (docs/SONG_VERSIONS.md) */
  async replaceDeletedSong(index: number, uuid: string) {
    const song = this.songs[index]
    if (!song || !this.mayChangeSong(song)) return
    try {
      await this.#playInstead(song, uuid)
    } catch (error) {
      this.#versionFailed(error, () => this.replaceDeletedSong(this.songs.indexOf(song), uuid))
    }
  }

  #versionFailed(error: unknown, again: () => Promise<void>): void {
    console.error('Error changing the version of a song:', error)
    toast(t('toast-setlist-version-failed'), {
      kind: 'error',
      details: errorMessage(error),
      action: { label: t('action-try-again'), run: () => void again() },
    })
  }

  /** Have the setlist play another version in place of a song's, once it is agreed whom the change is for, with a way to undo it */
  async #playInstead(song: RuntimeSong, uuid: string): Promise<void> {
    const { _setlistEntry: entry } = song
    const db = this._database()
    const playing = song._canonicalSong?.uuid ?? entry.songUuid
    const [was, now] = await Promise.all([db.getSong(playing), db.getSong(uuid)])
    if (!now) return
    const names = await namesOf(db, await db.getSongVariants(now.id, { includeDeleted: true }))
    const version = names(now).said
    // (a version made here has not entered the shared church library: nobody else could open it)
    if (!entry.local && !now.version && (await this._space()).team?.churchId) {
      toast(t('toast-setlist-version-not-in-library', { version }))
      return
    }
    if ((await this._agreeToChange(this.#placeOf(entry))) < 0) return
    const next = entryPlaying(entry, was ?? now, now)
    const changed = await this.#playVersion(entry, stored => {
      const { songUuid, songId, key, tempo } = next
      Object.assign(stored, { songUuid, songId, key, tempo })
      // (a structure is of the sections of the version it was set on)
      delete stored.structure
    })
    if (!changed) return
    // (the song's own `title` says "(Deleted)" of one that was)
    toast(t('toast-setlist-version-changed', { title: now.title, version }), {
      action: { label: t('action-undo'), run: () => void this.#undoVersion(entry, next) },
    })
  }

  /** Have the setlist play the version it did; a key, tempo or structure set since is kept */
  async #undoVersion(before: SetlistEntry, after: SetlistEntry) {
    try {
      await this.#playVersion(after, stored => {
        stored.songUuid = before.songUuid
        stored.songId = before.songId
        if (stored.key === after.key) stored.key = before.key
        if (stored.tempo === after.tempo) stored.tempo = before.tempo
        if (before.structure && !stored.structure) stored.structure = before.structure
      })
    } catch (error) {
      console.error('Error undoing the version of a song:', error)
      toast(t('toast-setlist-version-failed'), { kind: 'error', details: errorMessage(error) })
    }
  }

  /** Change which version the song of this entry is, wherever it now is in the setlist, and draw that song again; whether it was changed */
  async #playVersion(entry: SetlistEntry, change: (entry: SetlistEntry) => void) {
    // (as it is stored: a page left while the song was being drawn has the entry from before)
    const { songs } = this.currentSetlist as Setlist
    const index = songs.findIndex(stored => sameSong(stored, entry))
    const song = this.songs[index]
    if (!song) return false
    // (what is kept on this device is read again below)
    if (!this._disposed) this.saveState()
    await this.#changeEntry(index, change, false)
    const saved = this.currentSetlist?.songs[index]
    // (a page that was left has only to save it; and one drawn again meanwhile has it already)
    if (this._disposed || this.songs[index] !== song) return true
    if (!saved || saved.songUuid === song._setlistEntry.songUuid) return false
    await this.#replaceSong(index, saved)
    return true
  }

  /** Draw one song again from another entry, in its place, the rest of the page as it is */
  async #replaceSong(index: number, entry: SetlistEntry) {
    const before = this.songs[index]
    const [song] = await buildRuntimeSongs(
      { ...(this.currentSetlist as Setlist), songs: [entry] },
      { db: this._database(), parser: this.parser }
    )
    if (this._disposed || !song || this.songs[index] !== before) return
    this.songs[index] = song
    preloadPadKeysForSongs([song])
    await this.#carryToVersions()
    await this.annotations.load()
    /* v8 ignore next -- the view can be left while it loads: the guard every draw here has */
    if (this._disposed || this.songs[index] !== song) return
    this.loadState()

    const asSheet = this._melodyOn.has(index)
    if (this._songDrawn(index)) {
      this._undrawSong(index)
      // (another text: from its top)
      this._scrollsWhenDrawn.delete(`song-${index}`)
      await this._drawSong(index)
    }
    this.overview.refreshSongs()
    this.updateNavigationMenu()
    if (this.currentSongIndex !== index) return
    // (its bars, for the click and the pads; and its lead sheet, if it is shown as that and has one)
    await this.applyMelodyMode(index)
    void this.header.show(song, true)
    if (asSheet && !this._melodyOn.has(index)) this.navigateTo(index, { replace: true })
    this._tellMediaPlayer()
  }

  /** Move what this person keeps for the songs to the versions of them the setlist plays now */
  #carryToVersions(): Promise<void> {
    const db = this._database()
    return carryToVersions(
      this.currentSetlistId,
      this.songs.map(song => song._setlistEntry),
      async uuid => (await db.getSong(uuid))?.id ?? (await db.getSongIndex(uuid))?.songId
    )
  }

  async changeSongKeyInSetlist(shownAt: number, newKey: string) {
    const index = await this._agreeToChange(shownAt)
    if (index < 0) return
    await this.#changeEntry(index, entry => {
      entry.key = newKey
    })
  }

  /** Set the annotations everyone with the setlist sees on the song at `index` (docs/ANNOTATIONS.md) */
  async setAnnotations(index: number, annotations: SharedChartAnnotation[]) {
    await this.#changeEntry(index, entry => withAnnotations(entry, annotations), false)
  }

  /** The annotations drawn have changed: the bar says whether the song has one on the whole of it */
  annotationsShown() {
    this.header.showAnnotated()
  }

  /**
   * Whether the user can share an annotation on this setlist with everyone (docs/ANNOTATIONS.md). It is not asked about on someone
   * else's setlist: it takes nothing away, and the editor has them choose "Everyone" for it
   */
  async canShare(): Promise<boolean> {
    const space = await getSpaceById(this.spaceId())
    return this._mayControl && canShareAnnotations(space, this.currentSetlist)
  }

  /** Change the song at `index`, in the setlist as it is stored, and show it so */
  async #changeEntry(index: number, change: (entry: SetlistEntry) => void, rerender = true) {
    const shown = this.currentSetlist?.songs?.[index]
    if (!shown || !this.mayChangeSong(this.songs[index])) return
    await this.editSetlist(stored => {
      const entry = stored.songs[index]
      if (!entry || !sameSong(entry, shown)) return NO_CHANGE
      change(entry)
    })
    if (rerender && this.currentSetlistId) await this.renderSetlist(this.currentSetlistId)
  }

  async deleteSongFromSetlist(index: number) {
    try {
      const id = this.currentSetlistId
      const shown = this.currentSetlist?.songs[index]
      if (!id || !shown) {
        console.error('No current setlist')
        return
      }
      if (!this.mayChangeSong(this.songs[index])) return

      // Remove the song from the setlist as it is stored
      await this.editSetlist(stored => {
        if (!sameSong(stored.songs[index], shown)) return NO_CHANGE
        stored.songs.splice(index, 1)
        stored.songs.forEach((entry, i) => {
          entry.order = i
        })
      })

      // (what this device set for the songs after it is kept by song, so it moves up with them)
      const without = (songs: Set<number>) =>
        new Set([...songs].flatMap(at => (at === index ? [] : [at > index ? at - 1 : at])))
      this._melodyOn = without(this._melodyOn)
      // Reload the setlist
      await this.renderSetlist(id)
    } catch (error) {
      console.error('Error deleting song from setlist:', error)
      toast(t('toast-setlist-song-remove-failed'), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => this.deleteSongFromSetlist(index) },
      })
    }
  }

  _handleSectionDefaultsChanged() {
    if (Number.isNaN(this.currentSongIndex)) {
      return
    }
    this.sections.applyAll()
  }

  _handleCapoPreferenceChange() {
    const previous = this._capoEnabled
    this._capoEnabled = getCapoPreference()
    if (previous === this._capoEnabled) {
      return
    }
    this._applyCapoPreferenceToDisplays()
  }

  _applyCapoPreferenceToDisplays() {
    this.header.showCapoPreference()

    const songDisplays = this.root.querySelectorAll<SongDisplay>('song-display')
    songDisplays.forEach(display => {
      const song = this.songs[display.songIndex]
      if (this._capoEnabled && song) {
        display.capo = song.currentCapo || 0
      } else {
        display.capo = 0
      }
    })
    this._applyTuning()
  }
}

/** Undo a deletion: put the setlist back in the space it was deleted from */
async function restoreSetlist(spaceId: string, removed: RemovedSetlist): Promise<void> {
  try {
    const database = await openSpace(spaceId)
    try {
      await database.restoreSetlist(removed)
    } finally {
      database.db?.close()
    }
    toast(t('toast-setlist-restored', { title: setlistTitle(removed.setlist, 'short') }))
  } catch (error) {
    console.error('[SetlistInfo] Failed to bring the setlist back:', error)
    toast(t('toast-setlist-restore-failed'), { kind: 'error', details: errorMessage(error) })
  }
}
