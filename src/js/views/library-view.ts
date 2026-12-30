/**
 * The song library: a searchable list of songs, and the song you open from it.
 * The list and the song sit side by side in a scroll-snap container: opening a
 * song scrolls to it, and swiping back to the list closes it.
 *
 * Which song is open comes from the route (/songs/<uuid>): choosing a song
 * navigates there, and the view shows what the route says. The song is a <song-content>, which is given all that
 * is tried on it here and keeps none of it.
 */

import { Task } from '@lit/task'
import type { PropertyValues } from 'lit'
import { html, nothing } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import { createRef, ref } from 'lit/directives/ref.js'
import { styleMap } from 'lit/directives/style-map.js'
import { spaceTitle } from '../spaces/space-label.ts'
import { t } from '../text.ts'
import '../../components/app-header.ts'
import type { AddToSetlistDialog } from '../../components/add-to-setlist-dialog.ts'
import '../../components/add-to-setlist-dialog.ts'
import '../../components/song-sync-progress.ts'
import type { SongEditor } from '../../components/song-editor.ts'
import '../../components/song-editor.ts'
import type { KeyChangeEvent, KeySelector } from '../../components/key-selector.ts'
import '../../components/key-selector.ts'
import '../../components/song-clash-banner.ts'
import type {
  LeftOutChangeEvent,
  NoLeadSheetChangeEvent,
} from '../../components/library-space-filter.ts'
import '../../components/library-space-filter.ts'
import '../../components/sheetless-songs.ts'
import '../../components/song-card.ts'
import '../../components/song-bar.ts'
import '../../components/song-content.ts'
import type { SongInfoDialog, SongRangeChangedEvent } from '../../components/song-info-dialog.ts'
import type { SongVersionDialog } from '../../components/song-version-dialog.ts'
import '../../components/song-version-dialog.ts'
import type {
  SongVersionOpenEvent,
  SongVersionsChangedEvent,
} from '../../components/song-versions.ts'
import '../../components/song-info-dialog.ts'
import type { SongSelectEvent } from '../../components/song-list.ts'
import '../../components/song-list.ts'
import type { SectionActionEvent } from '../../components/song-section.ts'
import type {
  SongDisplayChangeEvent,
  SongSettingsPopover,
} from '../../components/song-settings-popover.ts'
import '../../components/musical-metadata-display.ts'
import '../../components/song-settings-popover.ts'
import type { StructureJumpEvent } from '../../components/structure-viewer.ts'
import '../../components/status-message.ts'
import { goTo } from '../app/navigation.ts'
import { buildUrl, type Route } from '../app/router.ts'
import { openModeOf } from '../chart/section-content.ts'
import { afterAction } from '../chart/section-rules.ts'
import { showSongAs, songShownAs } from '../chart/song-shown.ts'
import { libraryStructure, type ViewerEntry, viewerEntries } from '../chart/structure-viewer.ts'
import { getAvailableKeys, transposeKeyName, transposeSong } from '../chart/transpose.ts'
import type {
  ParsedChart,
  SectionState,
  SongIndexRecord,
  SongWithContent,
  Space,
} from '../data-types.ts'
import { watchData } from '../data-watcher.ts'
import { type ChordlessDB, openSpace } from '../db.ts'
import { importRoot } from '../import/stage-pdf.ts'
import type { ChartEditedEvent } from '../library/chart-edited.ts'
import { goToSection } from '../library/go-to-section.ts'
import {
  filterByPlace,
  type LibraryPlace,
  loadLeftOut,
  placesOf,
  saveLeftOut,
  spacePlaces,
} from '../library/library-spaces.ts'
import { withSongsFromElsewhere, withSpaceName } from '../library/other-songs.ts'
import { findSongs, lacksLeadSheet, onlyVersion } from '../library/song-choice.ts'
import { getLibrarySongs } from '../library/song-read.ts'
import { givenName, kindOf } from '../library/variant-name.ts'
import type { Score } from '../score/score.ts'
import { scoreWithKey } from '../score/score-shown.ts'
import { isEditMode, setBodyEditMode } from '../setlist/edit-mode-ui.ts'
import { parseTempoMetadata } from '../setlist/runtime-songs.ts'
import { startsAs } from '../setlist/section-defaults.ts'
import {
  getDevicePitchUp,
  getNashvilleMinor,
  getStructureViewer,
  PitchControlsEvent,
  PitchPreferenceEvent,
  SectionDefaultsEvent,
  StructureViewerEvent,
} from '../settings/preferences.ts'
import { findSong, withSpace } from '../spaces/all-spaces.ts'
import { getSpaceById, listSpaces } from '../spaces/space.ts'
import { mayDeleteSong, mayEditCharts } from '../spaces/team-roles.ts'
import { reportError } from '../telemetry/telemetry.ts'
import { toast } from '../toast.ts'
import { errorMessage } from '../utils/errors.ts'
import { warmSearch } from '../utils/song-filter.ts'
import { PageView, type ViewState } from './page-view.ts'

/** The preferences the open song is drawn with here: an instrument's pitch (its lead sheet), what sections show, and the order beside it */
const PREFERENCES = [
  PitchPreferenceEvent,
  PitchControlsEvent,
  SectionDefaultsEvent,
  StructureViewerEvent,
]

/** A song in the list of those deleted: with its space, and what kind of version it is */
type DeletedSong = SongIndexRecord & { space: Space; kind: string }

export class LibraryView extends PageView {
  /** The pause in typing before the search goes in the URL (a property for tests to shorten) */
  static searchPauseMs = 250

  static override properties = {
    ...PageView.properties,
    _search: { state: true },
    _noLeadSheet: { state: true },
    _heading: { state: true },
    _leftOut: { state: true },
    _songOpen: { state: true },
    _editing: { state: true },
    _parsed: { state: true },
    _states: { state: true },
    _score: { state: true },
    _mayEdit: { state: true },
    _isTeams: { state: true },
    _asSheet: { state: true },
    _clash: { state: true },
  }

  declare _search: string
  /** The list is of the songs with no lead sheet only: `?no-lead-sheet` in the URL */
  declare _noLeadSheet: boolean
  declare _heading: string
  /** The ids of the spaces whose songs are left out of the list */
  declare _leftOut: string[]
  /** A song is open: the header shows its controls */
  declare _songOpen: boolean
  /** Edit mode is on */
  declare _editing: boolean
  /** The open song's chart, in the key it is shown in; still the last one's while the list is come back to */
  declare _parsed: ParsedChart | null
  /** How each section is shown that was changed, for as long as the song is open: the rest are as they start (`startsAs`) */
  declare _states: (SectionState | undefined)[]
  /** The open song's lead sheet and the key it is written in, null where it has none (or it is looked for) */
  declare _score: { melody: Score; key: string } | null
  /** The open song's words and chords are the person's to change */
  declare _mayEdit: boolean
  /** The open song is of a team's library: a change of it is for everyone who has that */
  declare _isTeams: boolean
  /** The open song is shown as its lead sheet and not its chart, if it has one: `?melody` in the URL */
  declare _asSheet: boolean
  /** The open song is changed in two places and waits for a choice: its uuid, for the banner over it (docs/SONG_CLASH.md) */
  declare _clash: string | null

  #libraryList = createRef<HTMLElement>()
  #songView = createRef<HTMLElement>()
  #content = createRef<HTMLElement>()
  #infoDialog = createRef<SongInfoDialog>()
  #songEditor = createRef<SongEditor>()
  #versionDialog = createRef<SongVersionDialog>()
  #addDialog = createRef<AddToSetlistDialog>()
  #keySelector = createRef<KeySelector>()
  #settings = createRef<SongSettingsPopover>()

  // The open song
  #openUuid: string | null = null
  #song: SongWithContent | null = null
  /** Its chart as it is stored, in its own key */
  #stored: ParsedChart | null = null
  #syncing = 0

  constructor() {
    super()
    this._search = ''
    this._noLeadSheet = false
    this._heading = t('menu-library')
    this._leftOut = loadLeftOut()
    this._songOpen = false
    this._editing = isEditMode()
    this._parsed = null
    this._states = []
    this._score = null
    this._mayEdit = false
    this._isTeams = false
    this._asSheet = false
    this._clash = null
    // Songs, their charts and lead sheets, or the setlists using them were written (by the page, a sync, another
    // tab): the list is as it is now (the old one stays until then)
    watchData(this, ['song', 'chart', 'score', 'setlist'], () => {
      void this.#songs.run()
      if (this._editing) void this.#deleted.run()
      void this.#refreshSong()
    })
  }

  /**
   * The library, by title, each song with when it was last used; and the songs of the device's
   * other databases (shared setlists, other spaces) that it doesn't have
   */
  #songs = new Task(this, {
    task: async () => {
      // Every space's songs, each in its own space; what was received in shared setlists comes after,
      // for the ones no space has
      const spaces = await listSpaces()
      // (with libraries on, a church's teams read one library: its songs are listed once)
      const { onePerLibrary } = await import('../spaces/library-scope.ts')
      const listed = await onePerLibrary(spaces)
      const places = spacePlaces(spaces)
      const scored = new Set<string>()
      const own = (
        await Promise.all(
          listed.map(async space =>
            withSpaceName(
              await withSpace(space.id, async db => {
                for (const uuid of await db.getScoreUuids()) scored.add(uuid)
                return getLibrarySongs(db, { withLastUsage: true, allVariants: true })
              }),
              listed.length,
              places.get(space.id)?.label ?? spaceTitle(space),
              space.id
            )
          )
        )
      ).flat()
      const songs = withSongsFromElsewhere(own, [])
      this.#spaceNames = spacePlaces(spaces)
      this.#scored = scored
      const administered = spaces.filter(space => space.team?.role === 'admin')
      this.#administered = new Set(administered.map(space => space.id))
      this.#takesSheets = new Set(administered.filter(importRoot).map(space => space.id))
      warmSearch(songs)
      return songs
    },
    args: () => [],
  })

  #deleted = new Task(this, {
    args: () => [this._editing],
    task: async ([editing]): Promise<DeletedSong[]> => {
      if (!editing) return []
      const { onePerLibrary } = await import('../spaces/library-scope.ts')
      const spaces = (await listSpaces()).filter(
        space => !space.readOnly && mayDeleteSong(space.team?.role ?? null)
      )
      const libraries = await onePerLibrary(spaces)
      const deleted = await Promise.all(
        libraries.map(space =>
          withSpace(space.id, async db =>
            (await db.getAllSongIndex({ includeDeleted: true }))
              .filter(song => song.deletedAt)
              .map(async song => {
                const stored = await db.getSong(song.songUuid)
                return { ...song, space, kind: stored ? kindOf(stored) : '' }
              })
          ).then(songs => Promise.all(songs))
        )
      )
      return deleted.flat().sort((a, b) => a.title.localeCompare(b.title))
    },
  })

  #renderDeleted(deleted: DeletedSong[]) {
    if (!deleted.length) return ''
    return html`
      <details class="deleted-songs">
        <summary>${t('library-deleted-songs')}</summary>
        <ul>${deleted.map(
          song => html`
          <li>
            ${song.title}
            <span>${[spaceTitle(song.space), givenName(song), song.kind].filter(Boolean).join(' · ')}</span>
            <button type="button" class="btn" aria-label=${t('library-restore-song', { title: song.title })}
              @click=${() => this.#restoreSong(song.space.id, song.songUuid)}>${t('library-restore')}</button>
          </li>
        `
        )}</ul>
      </details>
    `
  }

  async #restoreSong(spaceId: string, songUuid: string): Promise<void> {
    try {
      await withSpace(spaceId, db => db.setSongDeleted(songUuid, false))
    } catch (error) {
      toast(t('library-restore-song-failed'), { kind: 'error', details: errorMessage(error) })
    }
  }

  /** The place each space's songs are in, for the filter bar (kept as the list is loaded) */
  #spaceNames: ReadonlyMap<string, LibraryPlace> = new Map()

  /** The versions of songs that have notation, and the spaces a lead sheet can be added in (kept as the list is loaded) */
  #scored: ReadonlySet<string> = new Set()
  #takesSheets: ReadonlySet<string> = new Set()
  /** The spaces of the churches this person is an admin of: the songs with no lead sheet are looked for in these, and for nobody else */
  #administered: ReadonlySet<string | undefined> = new Set()

  /** The database a song is in: its own space's */
  async #dbFor(song: SongWithContent): Promise<ChordlessDB> {
    // (every song the library shows is listed with its space)
    return openSpace(song.spaceId as string)
  }

  // ==================== Lifecycle ====================

  /** How far down the list was scrolled (what was searched for is in the URL) */
  override captureViewState(): ViewState {
    return { scroll: this.#libraryList.value?.scrollTop }
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('route')) this.#searchFromRoute()
  }

  override firstUpdated(): void {
    // Opened on a song: show it straight away, without sliding in from the list
    if (this.#route.songUuid) {
      this.#scrollTo(this.#songView.value, 'instant')
    }
    this.#observeScrollBack()
    void this.restoreScroll(this.#libraryList.value, this.restoredState?.scroll)
  }

  override updated(changed: PropertyValues<this>): void {
    if (changed.has('route')) {
      void this.#syncSong().then(() => this.#versionsFromRoute())
      this.#melodyFromRoute()
    }
  }

  // ==================== Melody ====================

  /** A route that asks for the other mode (a link, back) changes it, for the song that is open */
  #melodyFromRoute(): void {
    if (this.#route.songUuid && this.#song) this._asSheet = Boolean(this.#route.melody)
  }

  /** Show the open song as its lead sheet or its chart, and say so in the URL */
  #showSheet(on: boolean): void {
    const { melody: _was, ...route } = this.#route
    if (!route.songUuid || on === this._asSheet) return
    this._asSheet = on
    void goTo(buildUrl(on ? { ...route, melody: true } : route), { replace: true })
  }

  /** Look for the open song's lead sheet: a song with none is shown as its chart, whatever was asked */
  async #findScore(song: SongWithContent): Promise<void> {
    const record = await (await this.#dbFor(song)).getScore(song.uuid)
    // (the song may have changed while this was read)
    if (this.#song !== song) return
    this._score = scoreWithKey(record, song.originalKey)
    if (!this._score) this._asSheet = false
  }

  /** The song that is open was changed, perhaps in its details over it: its lead sheet, and the order it is sung in, are as they are now */
  async #refreshSong(): Promise<void> {
    const song = this.#song
    if (!song) return
    const form = (await (await this.#dbFor(song)).getSong(song.uuid))?.form ?? null
    if (this.#song !== song) return
    song.form = form
    this.requestUpdate()
    await this.#findScore(song)
  }

  override connectedCallback(): void {
    super.connectedCallback()
    // What a song is drawn with was changed in the preferences, over the page
    for (const { type } of PREFERENCES) window.addEventListener(type, this.#preferenceChanged)
  }

  #preferenceChanged = (): void => this.requestUpdate()

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    for (const { type } of PREFERENCES) window.removeEventListener(type, this.#preferenceChanged)
    clearTimeout(this.#searchTimeout)
    this.#syncing++
    // Edit mode is on <body>, which outlives this view
    this.#setEditMode(false)
  }

  // ==================== Route ====================

  /** The route it is shown for (the router only gives this view its own) */
  get #route(): Extract<Route, { name: 'songs' }> {
    return this.route as Extract<Route, { name: 'songs' }>
  }

  /**
   * What is searched for is in the URL (/songs?q=...), so it survives a reload, can be
   * linked to, and comes back with the back button. Typing replaces the entry, after a
   * pause (browsers limit how often the history can be changed).
   */
  #searchTimeout: ReturnType<typeof setTimeout> | undefined
  // The search this view has just put in the URL: the route that follows is its own echo
  #searchEcho: string | null = null

  #typed(value: string): void {
    this._search = value
    clearTimeout(this.#searchTimeout)
    this.#searchTimeout = setTimeout(() => {
      const search = value.trim()
      const route = this.#route
      if (route.songUuid || (route.search ?? '') === search) return
      this.#searchEcho = search
      void goTo(buildUrl({ ...route, search }), { replace: true })
    }, LibraryView.searchPauseMs)
  }

  /** Only the songs with no lead sheet, or all of them again: in the URL, as the search is, and with what is typed now */
  #narrow(noLeadSheet: boolean): void {
    clearTimeout(this.#searchTimeout)
    const url = buildUrl({
      name: 'songs',
      search: this._search.trim(),
      ...(noLeadSheet ? { noLeadSheet: true } : {}),
    })
    void goTo(url, { replace: true })
  }

  /** A route that names a search other than one this view put there (a link, reload, back) sets the box */
  #searchFromRoute(): void {
    const route = this.#route
    if (route.songUuid) return
    this._noLeadSheet = Boolean(route.noLeadSheet)
    const search = route.search ?? ''
    const echo = this.#searchEcho
    this.#searchEcho = null
    if (search === echo) return
    this._search = search
  }

  /** Show the song the route names, or the list if it names none */
  async #syncSong(): Promise<void> {
    const uuid = this.#route.songUuid ?? null
    if (uuid === this.#openUuid) return
    const sync = ++this.#syncing

    if (!uuid) {
      this.#closeSong()
      return
    }
    this.#openUuid = uuid
    try {
      const inSpace = await findSong(uuid)
      if (!inSpace) throw new Error(`Song not found: ${uuid}`)
      const song = { ...inSpace.song, spaceId: inSpace.space.id }
      if (sync !== this.#syncing) return
      await this.#viewSong(song)
    } catch (error) {
      console.error('Song not found:', uuid, error)
      reportError(error, { 'chordless.error.where': 'library.open-song' })
      this.#openUuid = null
      if (sync === this.#syncing) await goTo(buildUrl({ name: 'songs' }), { replace: true })
    }
  }

  /** Open a song of the list: its version, or the one chosen where it lists several */
  async #openSong(song: SongWithContent): Promise<void> {
    const dialog = this.#versionDialog.value as SongVersionDialog
    const version = onlyVersion(song) ?? (await dialog.choose(song, await this.#dbFor(song)))
    if (version) this.#openVersion(version.uuid)
  }

  #openVersion(songUuid: string): void {
    void goTo(buildUrl({ name: 'songs', songUuid }))
  }

  /** A chart was edited, or that was undone: show that variant, drawn again if it is the one that is open */
  #chartEdited(songUuid: string): void {
    this.#infoDialog.value?.close()
    if (songUuid !== this.#route.songUuid) {
      this.#openVersion(songUuid)
      return
    }
    this.#openUuid = null
    void this.#syncSong()
  }

  /** A route that asks for the song's versions (the link of <song-version-dialog>) opens them, once: a reload or going back does not */
  async #versionsFromRoute(): Promise<void> {
    const { versions, ...rest } = this.#route
    if (!versions || this.#song?.uuid !== rest.songUuid) return
    await goTo(buildUrl(rest), { replace: true })
    await this.#showInfo({ versions: true })
  }

  // ==================== Scrolling between the list and the song ====================

  #scrollTo(element: Element | null | undefined, behavior: ScrollBehavior = 'smooth'): void {
    element?.scrollIntoView({ behavior, block: 'nearest', inline: 'start' })
  }

  /**
   * Swiping back to the list closes the song. `scrollend` fires once a scroll has come to rest,
   * wherever it came from; a scroll of our own ends on the song, so only a swipe ends on the list.
   */
  #observeScrollBack(): void {
    const container = this.querySelector<HTMLElement>('#songs-content-container')
    /* v8 ignore next -- the view always renders its scroll container before observing it */
    if (!container) return
    const closeOnList = () => {
      if (this.#route.songUuid && container.scrollLeft < container.clientWidth / 2) {
        void goTo(buildUrl({ name: 'songs' }))
      }
    }
    if ('onscrollend' in window) {
      container.addEventListener('scrollend', closeOnList)
    } else {
      let timer: ReturnType<typeof setTimeout>
      container.addEventListener('scroll', () => {
        clearTimeout(timer)
        timer = setTimeout(closeOnList, 150)
      })
    }
  }

  // ==================== Header controls ====================

  // ==================== Single song ====================

  async #viewSong(song: SongWithContent): Promise<void> {
    this.#song = song
    this._clash = song.libraryClash ? song.uuid : null
    if (!song.chordpro) {
      console.error('Song has no ChordPro content!', song)
      throw new Error('Song has no ChordPro content')
    }

    const { parsed } = song
    this.#stored = parsed
    this._parsed = parsed
    this._states = []
    this._score = null
    this._asSheet = Boolean(this.#route.melody)
    this._heading = parsed.metadata.title || 'Untitled'

    this._songOpen = true
    if (parsed.metadata.key) this.#showRange()

    await this.updateComplete
    await this.#content.value?.querySelector('song-content')?.updateComplete
    // (from its top, wherever the last one was left)
    this.#content.value?.scrollTo({ top: 0, behavior: 'instant' })
    this.#scrollTo(this.#songView.value)
    await this.#findScore(song)
    await this.#findMayEdit(song)
  }

  #closeSong(): void {
    this.#openUuid = null
    this.#scrollTo(this.#libraryList.value)
    this._songOpen = false
    this._heading = t('menu-library')
    this.#setEditMode(false)
    this.#song = null
    this._clash = null
  }

  // ==================== Edit mode ====================

  // A leader looks through songs here to choose them for a setlist: the key and the sections are theirs to try, for as long as the
  // song is open, edit mode or not. None of it is saved. What is put right in the library is in the song's details, which say so.

  get #editMode(): boolean {
    return isEditMode()
  }

  #setEditMode(on: boolean): void {
    setBodyEditMode(on)
    this._editing = on
  }

  #toggleEditMode(): void {
    this.#setEditMode(!this.#editMode)
  }

  // ==================== Its words and chords ====================

  async #findMayEdit(song: SongWithContent): Promise<void> {
    const space = await getSpaceById((await this.#dbFor(song)).spaceId)
    if (this.#song === song) {
      this._mayEdit = mayEditCharts(space)
      this._isTeams = Boolean(space?.team)
    }
  }

  /** Change the open song itself (docs/CHART_EDITOR.md, "The song editor"), in the key it is being tried in */
  async #edit(): Promise<void> {
    const song = this.#song as SongWithContent
    const db = await this.#dbFor(song)
    const stored = await db.getSong(song.uuid)
    if (stored) await this.#songEditor.value?.edit(stored, db, { key: this._parsed?.metadata.key })
  }

  // ==================== Key ====================

  /** Give the key picker the chart's range, in its own key, or the melody's when it has none (a key is only shown for the song that is open) */
  #showRange(): void {
    const song = this.#song as SongWithContent
    const metadata = this.#stored?.metadata
    this.#keySelector.value?.showRangeOf(metadata, metadata?.key as string, async () =>
      (await this.#dbFor(song)).getScore(song.uuid)
    )
  }

  #changeKey(newKey: string): void {
    if (!newKey) return
    this.#showInKey(newKey)
  }

  #showInKey(targetKey: string | undefined): void {
    // Transpose a copy from the song's own key: transposeSong changes the chart
    // in place, and the stored one (shared with the parse cache) must stay as is
    const parsed = structuredClone(this.#stored as ParsedChart)
    const originalKey = parsed.metadata.key
    if (originalKey && targetKey && targetKey !== originalKey) {
      transposeSong(parsed, originalKey, targetKey, getNashvilleMinor())
    }
    parsed.metadata.key = targetKey
    this._parsed = parsed
  }

  // ==================== How it is shown ====================

  /** How each section of the open song is shown: as it was set here, or as the person has it for every song */
  #statesOf({ sections }: ParsedChart): SectionState[] {
    return sections.map((section, index) => this._states[index] ?? startsAs(section))
  }

  /** One of a section's controls was used: it does what it does in a setlist (section-rules.ts), for as long as the song is open */
  #act({ sectionIndex, action }: SectionActionEvent): void {
    // (it was pressed in the song that is open)
    const parsed = this._parsed as ParsedChart
    const section = parsed.sections[sectionIndex]
    const state = this.#statesOf(parsed)[sectionIndex]
    if (!section || !state) return
    const changed = [...this._states]
    changed[sectionIndex] = afterAction(state, action, { openMode: openModeOf(section) })
    this._states = changed
  }

  /** The whole song shown another way, from the bar: as in a setlist, and tried as everything here is */
  #showAs({ display }: SongDisplayChangeEvent): void {
    this.#showSheet(display === 'sheet')
    if (display === 'sheet') return
    const parsed = this._parsed as ParsedChart
    this._states = showSongAs(parsed.sections, this.#statesOf(parsed), display)
  }

  /** Put the open song in a setlist, as it is here now: the key it is in, and the sections that were changed (the rest start there as they do here) */
  async #addToSetlist(): Promise<void> {
    const song = this.#song as SongWithContent
    const { sections, metadata } = this._parsed as ParsedChart
    await (this.#addDialog.value as AddToSetlistDialog).open({
      song,
      spaceId: song.spaceId as string,
      key: metadata.key || null,
      tempo: (song.metadata?.tempo || null) as number | null,
      sections: Object.fromEntries(
        sections.flatMap(({ place }, index) => {
          const state = this._states[index]
          return state ? [[place ?? index, state]] : []
        })
      ),
    })
  }

  /** The order the open song is sung in, to list beside it: the library's, which is of its chart and not its lead sheet */
  #entries({ sections }: ParsedChart): ViewerEntry[] {
    const form = this.#song?.form
    if (!getStructureViewer() || (this._asSheet && this._score)) return []
    return viewerEntries(libraryStructure(form), form, sections)
  }

  // ==================== Reset, and info ====================

  /** The song's settings open under what the header says of it */
  #toggleSettings(event: Event): void {
    const settings = this.#settings.value as SongSettingsPopover
    settings.setTriggerButton(event.currentTarget as HTMLElement)
    settings.toggle()
  }

  /** Back to how the song opened: its own key, and its sections as they start (nothing to ask: nothing is lost) */
  #reset(): void {
    this.#settings.value?.close()
    if (!this.#stored) return
    this._states = []
    this.#showInKey(this.#stored.metadata.key)
  }

  /** The versions of a song changed (the list follows the writes): and the song may be gone, so back to the list */
  #versionsChanged(event: SongVersionsChangedEvent): void {
    if (event.songDeleted) void goTo(buildUrl({ name: 'songs' }), { replace: true })
  }

  /** The song's melody range was set in the info dialog: the key picker is given the new one */
  #rangeChanged(event: SongRangeChangedEvent): void {
    const metadata = this.#stored?.metadata
    if (!metadata || this.#song?.id !== event.songId) return
    if (event.value) metadata.x_chordless_range = event.value
    else delete metadata.x_chordless_range
    if (metadata.key) this.#showRange()
  }

  async #showInfo({ versions = false } = {}): Promise<void> {
    if (!this.#stored || !this.#song) return
    const dialog = this.#infoDialog.value as SongInfoDialog
    dialog.db = await this.#dbFor(this.#song)
    await dialog.show(this.#song.id, {
      title: this.#stored.metadata.title,
      open: this.#song.uuid,
      versions,
    })
  }

  // ==================== Template ====================

  #leftOutChanged(event: LeftOutChangeEvent): void {
    this._leftOut = event.leftOut
    saveLeftOut(event.leftOut)
  }

  /** The last list that was worked out, and what from */
  #list: { from: unknown[]; placed: SongWithContent[]; found: SongWithContent[] } | null = null

  /**
   * The songs of the places that are not left out, and those of them the search finds. They are new objects each time they are worked out, which
   * draws every card again, so they are kept until something they come from changes: the view is drawn for much else, as a song is open over the list
   */
  #listed(songs: SongWithContent[]) {
    const from = [songs, this._leftOut, this.#spaceNames, this._search]
    if (this.#list?.from.every((each, i) => each === from[i])) return this.#list
    const placed = filterByPlace(songs, this._leftOut, this.#spaceNames)
    this.#list = { from, placed, found: findSongs(placed, this._search) }
    return this.#list
  }

  #renderList(songs: SongWithContent[]) {
    if (songs.length === 0) {
      return html`<status-message
        state="empty"
        message=${t('status-library-empty')}
        detail=${t('status-library-empty-detail')}
      ></status-message>`
    }
    const names = this.#spaceNames
    const { placed, found } = this.#listed(songs)
    const lacks = (song: SongWithContent) =>
      this.#administered.has(song.spaceId) && lacksLeadSheet(song, this.#scored)
    // (a link to them opened by someone who is no admin is the library as it is)
    const onlySheetless = this._noLeadSheet && this.#administered.size > 0
    const select = (event: SongSelectEvent) => event.song && void this.#openSong(event.song)
    return html`<library-space-filter
        .places=${placesOf(songs, names)}
        .leftOut=${this._leftOut}
        .sheetless=${findSongs(placed).filter(lacks).length}
        .onlySheetless=${onlySheetless}
        @library-space-filter:change=${(event: LeftOutChangeEvent) => this.#leftOutChanged(event)}
        @library-space-filter:no-lead-sheet=${(event: NoLeadSheetChangeEvent) => this.#narrow(event.on)}
      ></library-space-filter>
      ${
        onlySheetless
          ? html`<sheetless-songs
              .songs=${found.filter(lacks)}
              .search=${this._search}
              .takesSheets=${this.#takesSheets}
              @song-list:select=${select}
            ></sheetless-songs>`
          : html`<song-list
              variant="library"
              empty-message=${t('status-songs-no-match')}
              .songs=${found}
              .search=${this._search}
              @song-list:select=${select}
            ></song-list>`
      }`
  }

  override render() {
    const parsed = this._parsed
    const key = this._songOpen ? parsed?.metadata.key : undefined
    const states = parsed ? this.#statesOf(parsed) : []
    const asSheet = this._asSheet && Boolean(this._score)
    return html`
      <app-header
        id="library-app-header"
        .heading=${this._heading}
        .editMode=${this._editing}
        .addLabel=${this._songOpen ? t('import-add-to-setlist') : ''}
        show-edit-toggle
        show-info-button
        @app-header:edit-mode-toggle=${() => this.#toggleEditMode()}
        @app-header:info-click=${() => this.#showInfo()}
        @app-header:add-click=${() => this.#addToSetlist()}
      >
        <div slot="controls" class="header-controls-slot">
          <!-- The same as a setlist's song has (setlist-header.ts): what it is played in, which is a button in edit mode, for its key and to reset it -->
          <musical-metadata-display
            id="library-musical-metadata"
            style=${styleMap({ display: this._songOpen ? null : 'none' })}
            .editMode=${this._editing}
            .keyValue=${key ?? ''}
            .bpm=${parseTempoMetadata(parsed?.metadata.tempo).bpm}
            .timeSignature=${parsed?.metadata.time ?? ''}
            @musical-metadata:settings-click=${(event: Event) => this.#toggleSettings(event)}
          ></musical-metadata-display>
          <song-settings-popover
            ${ref(this.#settings)}
            id="library-song-settings"
            .hasTempo=${false}
            @song-settings:reset-click=${() => this.#reset()}
          >
            <key-selector
              ${ref(this.#keySelector)}
              id="library-key-selector"
              slot="key-selector"
              .value=${key || '-'}
              .keys=${key ? getAvailableKeys(key) : []}
              .originalKey=${this.#song?.originalKey || this.#stored?.metadata.key || ''}
              .editMode=${this._editing}
              @key-selector:change=${(event: KeyChangeEvent) => this.#changeKey(event.value)}
            ></key-selector>
          </song-settings-popover>
        </div>
        <!-- The bar under the header, in edit mode, as a setlist's song has: how the whole song is shown -->
        <song-bar
          id="library-song-bar"
          slot="bar"
          ?hidden=${!this._songOpen}
          .editMode=${this._editing}
          .annotatable=${false}
          .editable=${this._mayEdit}
          .editForEveryone=${this._isTeams}
          .display=${asSheet ? 'sheet' : songShownAs(parsed?.sections ?? [], states)}
          .sheetUnavailable=${!this._score}
          @song-settings:display-change=${(event: SongDisplayChangeEvent) => this.#showAs(event)}
          @song-bar:edit=${() => this.#edit()}
        ></song-bar>
      </app-header>

      <main class="songs-main">
        <div class="songs-content-container" id="songs-content-container">
          <!-- The list (slides left when viewing a song) -->
          <div class="library-view" ${ref(this.#libraryList)}>
            <div class="song-library-header">
              <input
                type="search"
                id="song-search"
                class="song-search-input"
                placeholder=${t('songs-search')}
                .value=${this._search}
                @input=${(event: Event) => this.#typed((event.target as HTMLInputElement).value)}
              />
            </div>
            ${
              this._editing
                ? this.#deleted.render({
                    // (while it is read again it stays as it was, open if it was)
                    pending: () => this.#renderDeleted(this.#deleted.value ?? []),
                    complete: deleted => this.#renderDeleted(deleted),
                  })
                : ''
            }
            <song-sync-progress restore></song-sync-progress>
            <div id="song-library-list" class="song-library-list">
              ${this.#songs.render({
                pending: () =>
                  this.#songs.value
                    ? this.#renderList(this.#songs.value)
                    : html`<status-message state="loading" message=${t('status-songs-loading')}></status-message>`,
                complete: songs => this.#renderList(songs),
                error: error => {
                  console.error('Error loading songs:', error)
                  return html`<status-message
                    state="error"
                    message=${t('status-songs-failed')}
                  ></status-message>`
                },
              })}
            </div>
          </div>

          <!-- The song (slides in from the right) -->
          <div id="library-song-view" class="library-song-view" ${ref(this.#songView)}>
            ${this._clash ? html`<song-clash-banner .uuid=${this._clash}></song-clash-banner>` : nothing}
            <div
              id="library-song-content"
              class="library-song-content"
              ${ref(this.#content)}
              @song-section:action=${(event: SectionActionEvent) => this.#act(event)}
              @structure-viewer:jump=${(event: StructureJumpEvent) =>
                goToSection(event.currentTarget as HTMLElement, event.sectionIndex)}
            >
              ${
                parsed
                  ? keyed(
                      this.#stored,
                      html`<song-content
                        .parsed=${parsed}
                        .states=${states}
                        .editMode=${this._editing}
                        .entries=${this.#entries(parsed)}
                        .score=${this._score}
                        .sheetKey=${transposeKeyName(parsed.metadata.key || this._score?.key || '', getDevicePitchUp())}
                        .asSheet=${this._asSheet}
                      ></song-content>`
                    )
                  : html`<p>${t('library-select')}</p>`
              }
            </div>
          </div>
        </div>
      </main>

      <song-info-dialog
        id="library-song-info-dialog"
        library
        ${ref(this.#infoDialog)}
        @song-versions:changed=${(event: SongVersionsChangedEvent) => this.#versionsChanged(event)}
        @song-versions:open=${(event: SongVersionOpenEvent) => this.#openVersion(event.uuid)}
        @chart-editor:edited=${(event: ChartEditedEvent) => this.#chartEdited(event.uuid)}
        @song-info-dialog:range-changed=${(event: SongRangeChangedEvent) => this.#rangeChanged(event)}
      ></song-info-dialog>
      <song-editor
        ${ref(this.#songEditor)}
        @chart-editor:edited=${(event: ChartEditedEvent) => this.#chartEdited(event.uuid)}
      ></song-editor>
      <song-version-dialog ${ref(this.#versionDialog)}></song-version-dialog>
      <add-to-setlist-dialog ${ref(this.#addDialog)}></add-to-setlist-dialog>
    `
  }
}
customElements.define('library-view', LibraryView)

declare global {
  interface HTMLElementTagNameMap {
    'library-view': LibraryView
  }
}
