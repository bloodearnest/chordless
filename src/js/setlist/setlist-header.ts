/**
 * What the setlist page's header shows: the title, the song's key, capo and tempo, the bars under it in edit mode, and the buttons that are the
 * setlist's. All of it is worked out from what the page has, in one place (`#shown`), and drawn by `<setlist-header>`: whatever has changed, the
 * page says so in one way (`refresh`). What the header's controls do is the page's, which listens to them (SetlistPage._listenToControls).
 */

import type { KeySelector } from '../../components/key-selector.ts'
import type { HeaderShown, SetlistHeaderView, SongShown } from '../../components/setlist-header.ts'
import type { SetlistShare } from '../../components/setlist-share.ts'
import { buildUrl, type Route } from '../app/router.ts'
import { pitchShort } from '../chart/instrument-pitch.ts'
import { changesKey } from '../chart/key-changes.ts'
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
import { isEditMode } from './edit-mode-ui.ts'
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
  readonly access: Pick<
    AccessController,
    'mayControl' | 'mayChangeSong' | 'isTeams' | 'changesForEveryone'
  >
  /** How the person plays it: the capo, tuning and instrument pitch */
  readonly instrument: Pick<
    InstrumentController,
    'capoEnabled' | 'pitchEnabled' | 'tuning' | 'pitchOf' | 'onSetlist'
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
  /** The overview: whether it is in edit mode, and to have it show what has changed */
  readonly overview: { readonly editMode: boolean; refresh(): void }
  /** The annotations on its songs */
  readonly annotations: { hasForSong(index: number): boolean }
}

/** How long the header's controls take to fade, as app-header has it */
const FADE_MS = 300

export class SetlistHeader {
  host: HeaderHost
  /** The song its controls are of, null for the overview: the one before, while they fade to another */
  #song: RuntimeSong | null = null
  /** What it was last asked to show, though it may still be fading to it: a song, or null for the overview */
  #showing: RuntimeSong | null | undefined = undefined
  /** Counts what it was asked to show: a fade to what is no longer wanted changes nothing */
  #turn = 0
  #faded = false
  #titles = { heading: t('page-loading'), phoneHeading: '', subheading: '' }
  /** What the line above the overview's songs says (the leader and the type) */
  #subheader = ''
  /** What is looked for, of the song: whether it is shown as its lead sheet, whether it has one, and whether it has another version */
  #melodyMode = false
  #sheetUnavailable = false
  #hasVersions = false
  /** Whether the person may change the library's songs */
  #mayEditCharts = false
  /** Whether others have the library too: a change of its song is for them as well */
  #libraryIsTeams = false
  /** The pad sets there are, once they are asked for */
  #padSets: { id: string; name: string }[] | null = null
  /** The chart whose range the key picker was given */
  #rangeOf: unknown = null

  constructor(host: HeaderHost) {
    this.host = host
  }

  #find<T extends HTMLElement>(selector: string): T | null {
    return this.host.root.querySelector<T>(selector)
  }

  /** The song the info button is for: null on the overview */
  get songForInfo(): RuntimeSong | null {
    return this.#song
  }

  /**
   * Show a song in the header (its title, key, capo and tempo), or the setlist's overview (null).
   * The controls fade out and back in unless `instant`.
   */
  async show(song: RuntimeSong | null, instant = false) {
    const { currentSetlist } = this.host
    // On a phone the overview's title is the date alone, and the name (or, with none, the type of
    // service) a row under it: the top row has little room, and a song's key and tempo row would
    // otherwise change the header's height
    const onOverview = !song && currentSetlist
    const titles = {
      heading: song
        ? song.title
        : currentSetlist
          ? setlistTitle(currentSetlist, 'short')
          : 'Setlist',
      phoneHeading: onOverview ? formatSetlistDate(currentSetlist.date, 'compact') : '',
      subheading: onOverview ? currentSetlist.name || currentSetlist.type || '' : '',
    }
    // (by the song and not only its title: a setlist can have one twice in a row, in two keys)
    const isSame =
      this.#showing === song &&
      Object.entries(titles).every(([name, title]) => Reflect.get(this.#titles, name) === title)
    this.#showing = song
    this.#titles = titles
    void this.showScore(song)
    void this.#showSubheader(onOverview ? currentSetlist : null)
    if (isSame && !instant) {
      this.refresh()
      return
    }

    const turn = ++this.#turn
    if (!instant) {
      // Fade the controls out, change them while they cannot be seen, and fade them in: unless something else is to be shown by then
      this.#faded = true
      this.refresh()
      await sleep(FADE_MS)
      if (turn !== this.#turn) return
      this.#showControls(song)
      // (a moment for the DOM to take the change)
      await sleep(10)
      if (turn !== this.#turn) return
    } else this.#showControls(song)
    this.#faded = false
    this.refresh({ instant })
  }

  /** The controls are this song's from now: what they say of it that has to be looked for is */
  #showControls(song: RuntimeSong | null): void {
    // (the button stays as it is while the same song is looked at again: it may have the focus)
    if (this.#song?.songId !== song?.songId) this.#hasVersions = false
    this.#song = song
    this.#padSets = null
    this.refresh()
    this.refreshSubheader()
    if (!song) return
    void this.#lookForVersions(song)
    void this.#lookForRole()
  }

  /** Draw the header with everything as the page has it now: what has not changed draws nothing again */
  refresh(options?: { instant?: boolean }): void {
    this.#find<SetlistHeaderView>('setlist-header')?.show(this.#shown(), options)
    this.#showRange()
    this.#listPads()
  }

  #shown(): HeaderShown {
    const { access, currentSetlist, instrument } = this.host
    const dialog = this.#find<SetlistShare>('#setlist-share')
    return {
      ...this.#titles,
      song: this.#song && this.#songShown(this.#song),
      editing: { song: isEditMode(), overview: this.host.overview.editMode },
      faded: this.#faded,
      melodyMode: this.#melodyMode,
      sheetUnavailable: this.#sheetUnavailable,
      // (on the overview only, with a dot while the setlist is shared. A received share has no share dialog, so its button is a printer)
      shareAction: this.#song ? '' : dialog ? 'share' : 'print',
      shared: Boolean(dialog?.shared),
      sync:
        currentSetlist && !currentSetlist.received
          ? { setlistId: currentSetlist.id, spaceId: this.host._database().spaceId }
          : null,
      live: {
        sync: getLiveSyncStatus(),
        leader: getLiveSyncCanLead(),
        others: getLiveSyncOthers(),
      },
      controls: access.mayControl,
      team: access.isTeams,
      capoEnabled: instrument.capoEnabled,
      pitchEnabled: instrument.pitchEnabled,
      tuning: instrument.tuning(),
      instrument: this.instrumentSaid(this.#song),
      followedPitch: instrument.pitchOf(this.#song).followed,
      setlist: instrument.onSetlist(),
      // (a song that changes key has none)
      pads: { enabled: wantsPads() && !changesKey(this.#song?.parsed), sets: this.#padSets ?? [] },
    }
  }

  #songShown(song: RuntimeSong): SongShown {
    const { access, annotations, instrument, songs } = this.host
    const index = songs.indexOf(song)
    const key = song.currentKey ?? ''
    const tuning = instrument.tuning()
    const { structure } = song._setlistEntry
    return {
      index,
      key,
      keys: key ? getAvailableKeys(key) : [],
      originalKey: song.originalKey ?? '',
      mayChange: access.mayChangeSong(song),
      forEveryone: access.changesForEveryone(song),
      capo: normalizeCapo(song.currentCapo),
      // (the key the shapes are in at each capo starts from the tuning: a guitar tuned down plays higher)
      capoKey: key && tuning ? transposeKeyName(key, tuning) : key,
      pitch: instrument.pitchOf(song).own,
      bpm: song.currentBPM || null,
      time: song.metadata?.time || song.metadata?.timeSignature || '',
      display: this.host.isMelodyOn(song) ? 'sheet' : this.host.songDisplay(index),
      structure: structure ? runsFor(structure.steps, song.form) : null,
      hasForm: Boolean(songStructures(song.form)),
      hasVersions: this.#hasVersions,
      // (a received share has no editor, and a song that is not there nothing to edit)
      editable: this.#mayEditCharts && !song.missing && this.#find('#song-editor') !== null,
      editForEveryone: this.#libraryIsTeams,
      annotated: annotations.hasForSong(index),
      padSetId: getSongUserPrefs(song.songId, this.host._database().spaceId)?.padSetId,
    }
  }

  // ==================== What is looked for ====================

  /** The song the lead sheet was last looked for, so a slow lookup for an earlier one is dropped */
  #melodyFor: RuntimeSong | null = null

  /**
   * Whether the song has a lead sheet (it is greyed out in its settings for one that has none), and is shown as it: the header takes the page's
   * colour then, at once and not with the controls, as the page does
   */
  async showScore(song: RuntimeSong | null): Promise<void> {
    // (the lead sheet cannot be chosen while a new song's is looked for)
    if (!song || this.#melodyFor !== song) this.#sheetUnavailable = song !== null
    this.#melodyFor = song
    if (!song) this.#melodyMode = false
    this.refresh()
    if (!song) return
    const found = await this.host.melodyOf(song)
    if (this.#melodyFor !== song) return
    this.#sheetUnavailable = !found
    this.#melodyMode = Boolean(found) && this.host.isMelodyOn(song)
    this.refresh()
  }

  /** The version button: for whoever may change the song for the setlist, where it has a version other than the one playing */
  async #lookForVersions(song: RuntimeSong): Promise<void> {
    const versions = this.host.access.mayChangeSong(song)
      ? await this.host._database().getSongVariants(song.songId)
      : []
    if (this.#song !== song) return
    // (a chart whose lead sheet says the same is not offered)
    this.#hasVersions = listVersions(versions).listed.some(
      version => version.uuid !== song._setlistEntry.songUuid
    )
    this.refresh()
  }

  /** The edit button: for whoever may change the library's songs */
  async #lookForRole(): Promise<void> {
    const space = await this.host._space()
    this.#mayEditCharts = mayEditCharts(space)
    this.#libraryIsTeams = Boolean(space.team)
    this.refresh()
  }

  /** This user's pads for the song are chosen in the bar, where the media player and its pads are on */
  #listPads(): void {
    if (this.#padSets || !this.#song || !wantsPads()) return
    this.#padSets = []
    listPadSets()
      .then(sets => {
        this.#padSets = sets
        this.refresh()
      })
      .catch(error => console.warn('[SongSettings] Could not list the pad sets:', error))
  }

  /** The key picker marks each key by the chart's range, in its own key, or the melody's when it has none: given again only for another chart */
  #showRange(): void {
    const song = this.#song
    if (!song || this.#rangeOf === song.parsed) return
    this.#rangeOf = song.parsed
    this.#find<KeySelector>('#key-selector')?.showRangeOf(
      song.parsed?.metadata,
      song.originalKey ?? '',
      async () => this.host._database().getScore(song._setlistEntry.songUuid)
    )
  }

  /** The range of the song's chart was changed: show it */
  refreshRange(): void {
    this.#rangeOf = null
    this.refresh()
  }

  // ==================== In words ====================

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

  /** What the line above the overview's songs says */
  get subheader(): string {
    return this.#subheader
  }

  /** Have the overview show its line */
  refreshSubheader() {
    this.host.overview.refresh()
  }

  /** The instrument pitch as the metadata says it: "B♭", or nothing for concert pitch */
  instrumentSaid(song: RuntimeSong | null): string {
    const { shown } = this.host.instrument.pitchOf(song)
    return this.host.instrument.pitchEnabled && shown !== 'concert' ? pitchShort(shown) : ''
  }

  /** Where this setlist is: its URL, and for a share its key, which is in the fragment */
  liveUrl(): string {
    const route = this.host._routeFor(-1)
    // biome-ignore lint/plugin: the share key is the link's fragment
    return buildUrl(route) + (route.name === 'share' ? location.hash : '')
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
}
