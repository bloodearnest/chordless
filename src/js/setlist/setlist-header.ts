/**
 * What the setlist page's header shows: the title, the song's key, capo and tempo (the metadata
 * display, the key and capo pickers, the settings popover), and the buttons that are the
 * setlist's (share, differs from official, live) with their dialogs. It shows what the page has
 * (the setlist, the song being viewed); what the header's controls do is the page's, which
 * listens to them (SetlistPage._listenToControls).
 */

import type { AppHeader } from '../../components/app-header.ts'
import type { CapoSelector } from '../../components/capo-selector.ts'
import type { KeySelector } from '../../components/key-selector.ts'
import type { MusicalMetadataDisplay } from '../../components/musical-metadata-display.ts'
import type { PitchSelector } from '../../components/pitch-selector.ts'
import type { SetlistOverview } from '../../components/setlist-overview.ts'
import type { SetlistShare } from '../../components/setlist-share.ts'
import type { SetlistSyncMark } from '../../components/setlist-sync-mark.ts'
import '../../components/setlist-sync-mark.ts'
import type { SongBar } from '../../components/song-bar.ts'
import type { SongSettingsPopover } from '../../components/song-settings-popover.ts'
import { buildUrl, type Route } from '../app/router.ts'
import { pitchShort } from '../chart/instrument-pitch.ts'
import { runsFor, songStructures } from '../chart/song-structures.ts'
import { getAvailableKeys, transposeKeyName } from '../chart/transpose.ts'
import type { Setlist, Space } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { listVersions } from '../library/song-choice.ts'
import { getSongUserPrefs } from '../library/song-user-prefs.ts'
import { wantsPads } from '../media/media-player-loader.ts'
import { listPadSets } from '../media/pad-set-service.ts'
import { leaderName } from '../spaces/leaders.ts'
import { mayEditCharts } from '../spaces/team-roles.ts'
import {
  getLiveSyncCanLead,
  getLiveSyncOthers,
  getLiveSyncStatus,
  leadFollowers,
} from '../sync/live-sync-status.ts'
import { t } from '../text.ts'
import { normalizeCapo } from '../utils/capo.ts'
import { formatSetlistDate, setlistTitle } from '../utils/date-utils.ts'
import { sleep } from '../utils/sleep.ts'
import type { AccessController } from './access-controller.ts'
import { isEditMode, setBodyEditMode } from './edit-mode-ui.ts'
import type { InstrumentController } from './instrument-controller.ts'
import { SETLIST_TYPES } from './new-setlist.ts'
import type { RuntimeSong } from './runtime-songs.ts'

/** What the header asks of the page it is in */
export interface HeaderHost {
  readonly root: HTMLElement
  readonly songs: RuntimeSong[]
  /** The song being viewed, -1 for the overview */
  readonly currentSongIndex: number
  readonly currentSetlist: Setlist | undefined
  /** Whether the person may change the setlist for everyone (its songs' structures are theirs to set), and a song's key and tempo */
  readonly access: Pick<AccessController, 'mayControl' | 'mayChangeSong'>
  /** How the person plays it: the capo, tuning and instrument pitch */
  readonly instrument: Pick<
    InstrumentController,
    'capoEnabled' | 'pitchEnabled' | 'tuning' | 'pitchOf'
  >
  _database(): ChordlessDB
  _space(): Promise<Space>
  /** The song's melody and its key, or null when it has none */
  melodyOf(song: RuntimeSong): Promise<unknown>
  /** Whether the song is shown as its melody sheet */
  isMelodyOn(song: RuntimeSong): boolean
  /** How the parts of a song are shown, if they agree */
  songDisplay(songIndex: number): 'lyrics' | 'chords' | 'both' | ''
  /** The route of a song of this setlist, or of its overview (-1) */
  _routeFor(songIndex: number): Route
  /** The overview, once it is made */
  readonly overview: { readonly component: SetlistOverview | null }
  /** The annotations on its songs */
  readonly annotations: { hasForSong(index: number): boolean }
}

/** How long the header's controls take to fade, as app-header has it */
const FADE_MS = 300

/** The tempo the settings show for a song that has none */
const DEFAULT_BPM = 120

export class SetlistHeader {
  host: HeaderHost
  /** The song the info button is for: null on the overview */
  songForInfo: RuntimeSong | null = null
  /** What the header was last asked to show, though it may still be fading to it: a song, or null for the overview */
  #showing: RuntimeSong | null | undefined = undefined
  /** Counts what the header was asked to show: a fade to what is no longer wanted changes nothing */
  #turn = 0
  /** The key the capo picker last worked from, for a song with none of its own */
  #capoKey = ''
  /** What the line above the overview's songs says (the leader and the type) */
  #subheader = ''
  constructor(host: HeaderHost) {
    this.host = host
  }

  #find<T extends HTMLElement>(selector: string): T | null {
    return this.host.root.querySelector<T>(selector)
  }

  /** The song being viewed, if one is */
  get #song(): RuntimeSong | null {
    const { songs, currentSongIndex } = this.host
    return currentSongIndex >= 0 ? (songs[currentSongIndex] ?? null) : null
  }

  /**
   * Show a song in the header (its title, key, capo and tempo), or the setlist's overview (null).
   * The controls fade out and back in unless `instant`.
   */
  async show(song: RuntimeSong | null, instant = false) {
    const appHeader = this.#find<AppHeader>('#app-header')
    const { currentSetlist } = this.host
    const title = song
      ? song.title
      : currentSetlist
        ? setlistTitle(currentSetlist, 'short')
        : 'Setlist'
    if (!appHeader) return

    // On a phone the overview's title is the date alone, and the name (or, with none, the type of
    // service) a row under it: the top row has little room, and a song's key and tempo row would
    // otherwise change the header's height
    const onOverview = !song && currentSetlist
    const phoneHeading = onOverview ? formatSetlistDate(currentSetlist.date, 'compact') : ''
    const subheading = onOverview ? currentSetlist.name || currentSetlist.type || '' : ''

    appHeader.showEditToggle = true
    void this.showScore(song)
    void this.#showSubheader(onOverview ? currentSetlist : null)
    // (nothing to change. By the song and not only its title: a setlist can have one twice in a row, in two keys)
    if (
      this.#showing === song &&
      appHeader.heading === title &&
      appHeader.phoneHeading === phoneHeading &&
      appHeader.subheading === subheading &&
      !instant
    ) {
      return
    }

    this.#showing = song
    const turn = ++this.#turn
    if (instant) {
      appHeader.phoneHeading = phoneHeading
      appHeader.subheading = subheading
      appHeader.setTitleInstant(title)
      this.#showContent(song)
      // (a fade that was under way has left them out of sight, and does no more)
      this.#setControlsOpacity('1')
    } else {
      appHeader.phoneHeading = phoneHeading
      appHeader.subheading = subheading
      appHeader.heading = title
      await this.#fadeControls(turn, () => this.#showContent(song))
    }
  }

  /** The song the melody button was last worked out for, so a slow lookup for an earlier one is dropped */
  #melodyFor: RuntimeSong | null = null

  /**
   * The song's display choices, in its settings (edit mode): its lyrics, its chords, both, or its lead sheet
   * (greyed out for a song with none). The header takes the page's colour for the sheet (`melody-mode`).
   */
  async showScore(song: RuntimeSong | null): Promise<void> {
    const appHeader = this.#find<AppHeader>('#app-header')
    const bar = this.#find<SongBar>('#song-bar')
    /* v8 ignore next -- the header is there whenever the page is */
    if (!appHeader || !bar) return
    const changedSong = this.#melodyFor !== song
    this.#melodyFor = song
    if (!song) {
      bar.sheetUnavailable = false
      appHeader.melodyMode = false
      return
    }
    // (the lead sheet cannot be chosen while a new song's is looked for)
    if (changedSong) bar.sheetUnavailable = true
    this.showDisplay()
    const found = await this.host.melodyOf(song)
    if (this.#melodyFor !== song) return
    bar.sheetUnavailable = !found
    appHeader.melodyMode = Boolean(found) && this.host.isMelodyOn(song)
    this.showDisplay()
  }

  /** How the song is shown now, for the bar: the sheet, or what its parts agree on */
  showDisplay() {
    const bar = this.#find<SongBar>('#song-bar')
    const song = this.#song
    if (!bar || !song) return
    // ('' where its sections are shown different ways: no one way is chosen)
    bar.display = this.host.isMelodyOn(song)
      ? 'sheet'
      : this.host.songDisplay(this.host.currentSongIndex)
  }

  /**
   * The bar under the header, for the song shown (or none, on the overview): its annotation, and for a leader its structure in
   * the setlist (docs/RECONCILE.md, "Structures") and, where it has several, its version; and each person's capo and pitch where those are on
   */
  showBar(song: RuntimeSong | null) {
    const bar = this.#find<SongBar>('#song-bar')
    if (!bar) return
    bar.hidden = !song
    // (each person's: whatever the song)
    bar.capo = this.host.instrument.capoEnabled
    bar.pitch = this.host.instrument.pitchEnabled
    if (!song) return
    bar.songIndex = this.host.currentSongIndex
    bar.leader = this.host.access.mayControl
    bar.hasForm = Boolean(songStructures(song.form))
    const structure = song._setlistEntry.structure
    bar.structure = structure ? runsFor(structure.steps, song.form) : null
    this.showAnnotated()
    void this.#showVersions(song, bar)
    void this.#showEditable(song, bar)
  }

  /** Whether the song shown has its annotation, for the bar: with one, there is no button to add another */
  showAnnotated() {
    const bar = this.#find<SongBar>('#song-bar')
    if (bar) bar.annotated = this.host.annotations.hasForSong(this.host.currentSongIndex)
  }

  /** The edit button: for whoever may change the library's songs (a received share has no editor, and a song that is not there nothing to edit) */
  async #showEditable(song: RuntimeSong, bar: SongBar): Promise<void> {
    const isThere = Boolean(this.#find('#song-editor')) && !song.missing
    bar.editable = isThere && mayEditCharts(await this.host._space())
  }

  /** The song the version button was last worked out for */
  #versionsFor: RuntimeSong | null = null

  /** The version button: for whoever may change the song for the setlist, where it has a version other than the one playing */
  async #showVersions(song: RuntimeSong, bar: SongBar): Promise<void> {
    // (the button stays as it is while the same song is looked at again: it may have the focus)
    if (this.#versionsFor?.songId !== song.songId) bar.hasVersions = false
    this.#versionsFor = song
    const versions = this.host.access.mayChangeSong(song)
      ? await this.host._database().getSongVariants(song.songId)
      : []
    if (this.#versionsFor !== song) return
    // (a chart whose lead sheet says the same is not offered)
    bar.hasVersions = listVersions(versions).listed.some(
      version => version.uuid !== song._setlistEntry.songUuid
    )
  }

  /**
   * What the line above the overview's songs says: who leads the setlist, and the kind of service (which
   * is in the header already, under the date, when the setlist has no name). A song has none.
   */
  async #showSubheader(setlist: Setlist | null) {
    if (!setlist) return
    const type = setlist.type === SETLIST_TYPES.OTHER || !setlist.name ? '' : setlist.type
    const say = (leader: string) => [leader, type].filter(Boolean).join(' · ')
    // (a setlist received by link has its leader's name with it; for one of a space it is read, so
    // the type is shown at once and the leader when it is there)
    this.#subheader = say(setlist.received?.leaderName?.trim() ?? '')
    this.refreshSubheader()
    if (setlist.received) return
    const people = await this.host._database().getAllPeople()
    // (the page may have moved on, or the setlist been edited, while the people were read)
    if (this.host.currentSetlist === setlist && this.host.currentSongIndex < 0) {
      this.#subheader = say(leaderName(people, setlist.leaderId, setlist.leaderName))
      this.refreshSubheader()
    }
  }

  /** Give the overview its line (the page calls it when the overview is made) */
  refreshSubheader() {
    const overview = this.host.overview.component
    if (overview) overview.subheader = this.#subheader
  }

  /**
   * The header's share button: on the overview only, with a dot while the setlist is shared. A received share has no share dialog, so
   * its button is a printer
   */
  refreshShareButton() {
    const appHeader = this.#find<AppHeader>('#app-header')
    if (!appHeader) return
    const dialog = this.#find<SetlistShare>('#setlist-share')
    appHeader.shareAction = this.#song ? '' : dialog ? 'share' : 'print'
    appHeader.shared = Boolean(dialog?.shared)
  }

  #showContent(song: RuntimeSong | null) {
    const musicalMetadata = this.#find<MusicalMetadataDisplay>('#musical-metadata')
    const keySelector = this.#find<KeySelector>('#key-selector')
    const capoSelector = this.#find<CapoSelector>('#capo-selector')
    const { capoEnabled } = this.host.instrument

    if (song) {
      if (song.currentKey) {
        this.showKey(song.currentKey)
      } else if (keySelector) {
        keySelector.value = '-'
        keySelector.keys = []
      }
      if (capoSelector && capoEnabled) this.showCapo(song.currentCapo, song.currentKey)
      this.showPitch()
      this.showSongSettings()
      if (musicalMetadata) {
        musicalMetadata.keyValue = song.currentKey || ''
        musicalMetadata.capoValue = capoEnabled ? (song.currentCapo ?? 0) : 0
        musicalMetadata.tuning = this.host.instrument.tuning()
        musicalMetadata.instrument = this.instrumentSaid(song)
        musicalMetadata.bpm = song.currentBPM || null
        musicalMetadata.timeSignature = song.metadata?.time || song.metadata?.timeSignature || ''
        musicalMetadata.style.display = ''
      }
      this.songForInfo = song
      this.showButtons()
      this.showBar(song)
    } else {
      this.showBar(null)
      // The overview: no song's metadata or key
      if (musicalMetadata) musicalMetadata.style.display = 'none'
      if (keySelector) {
        keySelector.value = '-'
        keySelector.keys = []
      }
      if (capoSelector) capoSelector.referenceKey = ''
      this.songForInfo = null
      this.showButtons()
    }
  }

  #setControlsOpacity(opacity: '0' | '1') {
    const controls = this.#find('.header-controls-slot')
    if (controls) controls.style.opacity = opacity
  }

  /** Fade the header's controls out, change them while they cannot be seen, and fade them in: unless something else is to be shown by then */
  async #fadeControls(turn: number, change: () => void) {
    this.#setControlsOpacity('0')
    await sleep(FADE_MS)
    if (turn !== this.#turn) return
    change()
    // (a moment for the DOM to take the change)
    await sleep(10)
    if (turn === this.#turn) this.#setControlsOpacity('1')
  }

  /** Show new values in the song's metadata display (after a change to its key, capo or tempo) */
  showMetadata(
    shown: Partial<
      Pick<MusicalMetadataDisplay, 'keyValue' | 'capoValue' | 'bpm' | 'tuning' | 'instrument'>
    >
  ) {
    const musicalMetadata = this.#find<MusicalMetadataDisplay>('#musical-metadata')
    if (musicalMetadata) Object.assign(musicalMetadata, shown)
  }

  /** The instrument pitch as the metadata says it: "B♭", or nothing for concert pitch */
  instrumentSaid(song: RuntimeSong | null): string {
    const { shown } = this.host.instrument.pitchOf(song)
    return this.host.instrument.pitchEnabled && shown !== 'concert' ? pitchShort(shown) : ''
  }

  /** The instrument pitch changed: the picker for the song, and what the metadata says */
  showPitch() {
    const song = this.#song
    this.showMetadata({ instrument: this.instrumentSaid(song) })
    const selector = this.#find<PitchSelector>('#pitch-selector')
    if (!selector) return
    const bar = this.#find<SongBar>('#song-bar')
    if (bar) bar.pitch = this.host.instrument.pitchEnabled
    if (!this.host.instrument.pitchEnabled || !song) return
    const { own, followed } = this.host.instrument.pitchOf(song)
    selector.value = own ?? ''
    selector.followed = followed
    selector.follows = 'the setlist'
    selector.editMode = isEditMode()
  }

  /** The tuning changed: the song's metadata says so, and the capo picker shows the keys from it */
  showTuning() {
    this.showMetadata({ tuning: this.host.instrument.tuning() })
    this.showCurrentCapo()
  }

  /** The page changed between the overview and a song: the live icon says whether it can lead, and the share button is the overview's */
  showButtons() {
    this.refreshLive()
    this.refreshShareButton()
    this.refreshSubheader()
  }

  /** Where this setlist is: its URL, and for a share its key, which is in the fragment */
  liveUrl(): string {
    const route = this.host._routeFor(-1)
    // biome-ignore lint/plugin: the share key is the link's fragment
    return buildUrl(route) + (route.name === 'share' ? location.hash : '')
  }

  /**
   * The live icon: grey while the channel is down, a blue radio symbol once it is up and this device can only
   * receive, a blue circle with a white symbol for a leader (a writer on a team's setlist), who also sees how many
   * other devices have the setlist open. A leader can press it on a song to move everyone to that song. It is not
   * there when there is no room to join.
   */
  refreshLive() {
    const icon = this.#find('#live-status')
    if (!icon) return
    const sync = getLiveSyncStatus()
    icon.hidden = !sync
    delete icon.dataset.sync
    delete icon.dataset.role
    delete icon.dataset.lead
    delete icon.dataset.others
    if (!sync) return
    icon.dataset.sync = sync
    const leader = getLiveSyncCanLead()
    const others = getLiveSyncOthers()
    if (sync === 'connected') icon.dataset.role = leader ? 'leader' : 'follower'
    const lead = leader && this.#song !== null
    if (lead) icon.dataset.lead = 'true'
    // (the count is the leader's, and "9+" is as much as the badge has room for)
    if (leader && others > 0) icon.dataset.others = others > 9 ? '9+' : String(others)
    const label =
      leader && others > 0
        ? t(lead ? 'live-status-lead-others' : 'live-status-others', { count: others })
        : lead
          ? t('live-status-lead')
          : t(
              sync === 'connected'
                ? 'live-status-connected'
                : sync === 'connecting'
                  ? 'live-status-connecting'
                  : 'live-status-offline'
            )
    icon.setAttribute('aria-label', label)
    icon.title = label
    icon.setAttribute('aria-disabled', String(!lead))
  }

  /** The mark that says whether what was changed here is on the server: not of a share that was received, which is nobody's to send */
  watchSync(setlist: Setlist) {
    const mark = this.#find<SetlistSyncMark>('#setlist-sync')
    if (!mark || setlist.received) return
    mark.setlistId = setlist.id
    mark.spaceId = this.host._database().spaceId
  }

  /** The live icon was pressed on a song, by a leader (the page checks): send everyone to the song being viewed */
  leadToSong(): boolean {
    const { currentSetlist } = this.host
    const index = this.host.currentSongIndex
    /* v8 ignore next -- a song is shown only when the setlist is there */
    if (!currentSetlist) return false
    return leadFollowers({ setlist: currentSetlist.id, song: index })
  }

  /** Hand the share dialog the setlist */
  refreshShare() {
    const dialog = this.#find<SetlistShare>('#setlist-share')
    const { currentSetlist } = this.host
    if (!dialog || !currentSetlist) return
    dialog.setlist = currentSetlist
    dialog.db = this.host._database()
    dialog.songs = this.host.songs
  }

  /** Show a key in the key picker, with the keys around it and the song's original */
  showKey(key: string) {
    const keySelector = this.#find<KeySelector>('#key-selector')
    if (!keySelector) return
    keySelector.value = key
    keySelector.keys = getAvailableKeys(key)
    keySelector.originalKey = this.#song?.originalKey ?? ''
    // (the chart's range, in its own key, or the melody's when it has none)
    const song = this.#song
    keySelector.showRangeOf(song?.parsed.metadata, song?.originalKey ?? '', async () =>
      song ? this.host._database().getScore(song._setlistEntry.songUuid) : undefined
    )
    keySelector.editMode = isEditMode() && this.host.access.mayChangeSong(song)
  }

  /** Show the song being viewed's key in the key picker */
  showCurrentKey() {
    const key = this.#song?.currentKey
    if (key) this.showKey(key)
  }

  /** Show a capo in the capo picker (when the capo is on), against `key` or the last one shown */
  showCapo(value: unknown, key: string | null | undefined = null) {
    if (!this.host.instrument.capoEnabled) return
    const capoSelector = this.#find<CapoSelector>('#capo-selector')
    if (!capoSelector) return
    capoSelector.value = normalizeCapo(value)
    // (the key the shapes are in at each capo starts from the tuning: a guitar tuned down plays higher)
    const tuning = this.host.instrument.tuning()
    capoSelector.referenceKey =
      (key && tuning ? transposeKeyName(key, tuning) : key) || this.#capoKey || ''
    this.#capoKey = capoSelector.referenceKey
    capoSelector.editMode = isEditMode()
  }

  /** Show the capo picker if the capo is on, with the song being viewed's capo */
  showCurrentCapo() {
    const capoSelector = this.#find<CapoSelector>('#capo-selector')
    if (!capoSelector || !this.host.instrument.capoEnabled) return
    const song = this.#song
    this.showCapo(song?.currentCapo, song?.currentKey)
  }

  /** The capo was turned on or off: show the picker, or hide it */
  showCapoPreference() {
    const capoSelector = this.#find<CapoSelector>('#capo-selector')
    if (!capoSelector) return
    const bar = this.#find<SongBar>('#song-bar')
    if (bar) bar.capo = this.host.instrument.capoEnabled
    const song = this.#song
    if (this.host.instrument.capoEnabled && song) this.showCapo(song.currentCapo, song.currentKey)
    else capoSelector.referenceKey = ''
  }

  /** The song settings popover, for the song being viewed: its tempo, and this user's pad choice */
  showSongSettings() {
    const popover = this.#find<SongSettingsPopover>('#song-settings-popover')
    const song = this.#song
    if (!popover || !song) return

    popover.bpmValue = song.currentBPM || DEFAULT_BPM
    popover.bpmLocked = !this.host.access.mayChangeSong(song)
    // This user's pads for the song (theirs alone: not in the setlist, so a user who can only read it can choose them too),
    // in the bar: only where the media player and its pads are on
    const bar = this.#find<SongBar>('#song-bar')
    if (!bar) return
    bar.pads = wantsPads()
    if (bar.pads) {
      bar.padSetId = getSongUserPrefs(song.songId, this.host._database().spaceId)?.padSetId
      listPadSets()
        .then(sets => {
          bar.padSets = sets
        })
        .catch(error => console.warn('[SongSettings] Could not list the pad sets:', error))
    }
  }

  /** Edit mode was left: the header and its pickers say so at once (no fade) */
  leaveEditMode() {
    setBodyEditMode(false)
    const appHeader = this.#find<AppHeader>('#app-header')
    if (appHeader) appHeader.editMode = false
    const keySelector = this.#find<KeySelector>('#key-selector')
    if (keySelector) keySelector.editMode = false
    const capoSelector = this.#find<CapoSelector>('#capo-selector')
    if (capoSelector) capoSelector.editMode = false
    const pitchSelector = this.#find<PitchSelector>('#pitch-selector')
    if (pitchSelector) pitchSelector.editMode = false
    const bar = this.#find<SongBar>('#song-bar')
    if (bar) bar.editMode = false
  }
}
