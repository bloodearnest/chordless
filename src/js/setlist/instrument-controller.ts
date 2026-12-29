/**
 * How the person plays a setlist (docs/PERSONAL_LAYER.md, "How I play it"): the tuning of their guitar, the pitch of their instrument, which a
 * song can have its own of, and whether capos are shown. All of it is theirs, kept on this device. It says what each song's chords are written
 * for, and shows it on the overview, in its bar and in the header.
 */
import type { SetlistBar } from '../../components/setlist-bar.ts'
import type { SetlistOverview } from '../../components/setlist-overview.ts'
import { type PitchId, pitchSemitones } from '../chart/instrument-pitch.ts'
import type { Tuning } from '../chart/tuning.ts'
import {
  CapoPreferenceEvent,
  getCapoPreference,
  getPitchControlsPreference,
  getPitchPreference,
  getTuningPreference,
  PitchControlsEvent,
  PitchPreferenceEvent,
  TuningPreferenceEvent,
} from '../settings/preferences.ts'
import { normalizeCapo } from '../utils/capo.ts'
import {
  loadSetlistPitch,
  loadSetlistTuning,
  loadSongPitches,
  type SongRef,
  saveSetlistPitch,
  saveSetlistTuning,
  saveSongPitch,
} from './local-state.ts'
import type { RuntimeSong } from './runtime-songs.ts'

/** What the controller asks of the page it is in */
export interface InstrumentHost {
  readonly root: HTMLElement
  readonly songs: RuntimeSong[]
  /** The song being viewed, -1 for the overview */
  readonly currentSongIndex: number
  readonly currentSetlistId: string | null
  /** The overview, once it is made */
  readonly overview: { readonly component: SetlistOverview | null }
  readonly header: { showTuning(): void; showPitch(): void; showCapoPreference(): void }
  /** Have every song that is drawn shown as everything is for it now */
  refreshSongs(): void
}

export class InstrumentController {
  #host: InstrumentHost
  /** The capo and tuning controls are on */
  capoEnabled = getCapoPreference()
  /** The instrument pitch controls are on */
  pitchEnabled = getPitchControlsPreference()
  /** This setlist's own tuning and pitch, or null for the device's */
  #tuning: Tuning | null = null
  #pitch: PitchId | null = null

  constructor(host: InstrumentHost) {
    this.#host = host
  }

  get #entries(): SongRef[] {
    return this.#host.songs.map(song => song._setlistEntry)
  }

  // ==================== What is kept ====================

  /** Read what this device keeps of it for the setlist, and give each song its capo (`capos`, by place) and pitch */
  load(capos: Record<string, unknown>): void {
    const { songs, currentSetlistId: id } = this.#host
    this.#tuning = loadSetlistTuning(id)
    this.#pitch = loadSetlistPitch(id)
    const pitches = loadSongPitches(id, this.#entries)
    songs.forEach((song, index) => {
      song.currentPitch = pitches[index] ?? null
    })
    // (with the controls off too: they are kept, and only not shown)
    for (const [index, capo] of Object.entries(capos)) {
      const song = songs[Number(index)]
      if (song) song.currentCapo = normalizeCapo(capo)
    }
  }

  /** The capos to keep, by the song's place: those there are, whether they are shown or not */
  capos(): Record<number, number> {
    return Object.fromEntries(
      this.#host.songs.flatMap(({ currentCapo }, index) =>
        currentCapo ? [[index, currentCapo]] : []
      )
    )
  }

  // ==================== What the chords are written for ====================

  /** What a song's chords are given: null follows the device's, and with its controls off each is as if there were none */
  chordsFor(song: RuntimeSong): { capo: number; tuning: Tuning | null; pitch: PitchId | null } {
    return {
      capo: this.capoEnabled ? song.currentCapo || 0 : 0,
      tuning: this.setlistTuning(),
      pitch: this.pitchEnabled ? (song.currentPitch ?? this.#pitch) : 'concert',
    }
  }

  /** The setlist's tuning: null follows the device's, and standard with the controls off */
  setlistTuning(): Tuning | null {
    return this.capoEnabled ? this.#tuning : 0
  }

  /** How the guitar is tuned now: the setlist's, or the device's, when the capo and tuning controls are on */
  tuning(): Tuning {
    return this.capoEnabled ? (this.#tuning ?? getTuningPreference()) : 0
  }

  /** The instrument pitch a song has now, and the one it follows (the setlist's, or the device's), as the header shows them */
  pitchOf(song: RuntimeSong | null): { own: PitchId | null; followed: PitchId; shown: PitchId } {
    const followed = this.#pitch ?? getPitchPreference()
    const own = song?.currentPitch ?? null
    return { own, followed, shown: own ?? followed }
  }

  /** How far up the instrument pitch moves the notes of a song's lead sheet: the song's, the setlist's or the device's, none with the controls off */
  pitchUpFor(song: RuntimeSong): number {
    return this.pitchEnabled ? pitchSemitones(this.pitchOf(song).shown) : 0
  }

  // ==================== Changing it ====================

  /** A tuning was chosen for this setlist (null: the device's again) */
  changeTuning(tuning: Tuning | null): void {
    this.#tuning = tuning
    saveSetlistTuning(this.#host.currentSetlistId, tuning, this.#entries)
    this.#applyTuning()
  }

  /** An instrument pitch was chosen for this setlist (null: the device's again) */
  changePitch(pitch: PitchId | null): void {
    this.#pitch = pitch
    saveSetlistPitch(this.#host.currentSetlistId, pitch, this.#entries)
    this.#applyPitch()
  }

  /** An instrument pitch was chosen for the song being viewed (null: its setlist's again) */
  changeSongPitch(pitch: PitchId | null): void {
    const { songs, currentSongIndex, currentSetlistId } = this.#host
    const song = songs[currentSongIndex]
    if (!this.pitchEnabled || !song || song.currentPitch === pitch) return
    song.currentPitch = pitch
    saveSongPitch(currentSetlistId, song._setlistEntry, pitch, this.#entries)
    this.#applyPitch()
  }

  /** Follow the device's preferences, for as long as the page is open */
  listen(signal: AbortSignal): void {
    const capo = () => this.#capoPreferenceChanged()
    window.addEventListener('storage', capo, { signal })
    window.addEventListener(CapoPreferenceEvent.type, capo, { signal })
    window.addEventListener(TuningPreferenceEvent.type, () => this.#applyTuning(), { signal })
    window.addEventListener(PitchPreferenceEvent.type, () => this.#applyPitch(), { signal })
    window.addEventListener(
      PitchControlsEvent.type,
      () => {
        this.pitchEnabled = getPitchControlsPreference()
        this.#applyPitch()
      },
      { signal }
    )
  }

  #capoPreferenceChanged(): void {
    const enabled = getCapoPreference()
    if (enabled === this.capoEnabled) return
    this.capoEnabled = enabled
    this.#host.header.showCapoPreference()
    this.#applyTuning()
  }

  // ==================== Showing it ====================

  /** On the overview, which says what is not the usual, and in its bar, where it is changed */
  showOnOverview(): void {
    const shown = {
      showTuning: this.capoEnabled,
      tuning: this.#tuning,
      deviceTuning: getTuningPreference(),
      showPitch: this.pitchEnabled,
      pitch: this.#pitch,
      devicePitch: getPitchPreference(),
    }
    const { overview, root } = this.#host
    for (const place of [overview.component, root.querySelector<SetlistBar>('#setlist-bar')])
      if (place) Object.assign(place, shown)
  }

  /** There, in each song's chords, and in the song's header */
  #applyTuning(): void {
    this.showOnOverview()
    this.#host.refreshSongs()
    this.#host.header.showTuning()
  }

  /** The same. (A song shown as its lead sheet is engraved again at the new pitch; one that is not drawn, when it is) */
  #applyPitch(): void {
    this.showOnOverview()
    this.#host.refreshSongs()
    this.#host.header.showPitch()
  }
}
