import type { LoadedSong, ParsedChart, SectionState } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import {
  clearSongUserPrefs,
  getSongUserPrefs,
  type SongUserPrefs,
  saveSongUserPrefs,
} from '../song-user-prefs.ts'
import { normalizeCapo } from '../utils/capo.ts'
import type { SongModel } from './song-model.ts'

/**
 * LibrarySong - Song model for library view
 *
 * Storage:
 * - Key/Tempo: Saved to canonical song in IndexedDB (shared across all users)
 * - Capo: not saved. A capo is chosen for a song in a setlist, not for the song: one set here is
 *   a try-out, for as long as this model lasts
 * - Section visibility: Saved to song-user-prefs in localStorage (per-user, per-song)
 *
 * Priority for sections:
 * 1. Song-user-prefs (localStorage)
 * 2. App defaults
 */
/** Changes made but not yet saved */
interface PendingChanges {
  key: string | null
  tempo: number | null
  capo: number | null
  /** By the number each section is kept under (`ChartSection.place`) */
  sectionStates: Record<number, SectionState>
}

export class LibrarySong implements SongModel {
  _song: LoadedSong
  _db: ChordlessDB
  _spaceId: string
  _pendingChanges: PendingChanges

  /**
   * @param song - Full song object with parsed content
   * @param db - Database instance
   * @param spaceId - Space ID
   */
  constructor(song: LoadedSong, db: ChordlessDB, spaceId: string) {
    this._song = song
    this._db = db
    this._spaceId = spaceId

    // In-memory state for changes before save
    this._pendingChanges = {
      key: null,
      tempo: null,
      capo: null,
      sectionStates: {},
    }
  }

  // ==================== Core Properties ====================

  get id(): string {
    return this._song.id
  }

  get uuid(): string {
    return this._song.uuid
  }

  get title(): string {
    return this._song.title || 'Untitled'
  }

  get artist(): string | null {
    return this._song.author || this._song.artist || null
  }

  get parsed(): ParsedChart {
    return this._song.parsed
  }

  // ==================== Mutable Properties ====================

  getKey(): string | null | undefined {
    // Return pending change if it exists, otherwise current key
    if (this._pendingChanges.key !== null) {
      return this._pendingChanges.key
    }
    return this._song.key
  }

  setKey(key: string): void {
    this._pendingChanges.key = key
  }

  getOriginalKey(): string | null | undefined {
    return this._song.originalKey || this._song.key
  }

  getTempo(): number | null | undefined {
    // Return pending change if it exists, otherwise current tempo
    if (this._pendingChanges.tempo !== null) {
      return this._pendingChanges.tempo
    }
    return this._song.tempo
  }

  setTempo(tempo: number): void {
    this._pendingChanges.tempo = tempo
  }

  getOriginalTempo(): number | null | undefined {
    return this._song.originalTempo || this._song.tempo
  }

  /** The capo being tried out (none unless one was set): never saved, see above */
  getCapo(): number {
    return this._pendingChanges.capo ?? 0
  }

  setCapo(capo: number | string): void {
    this._pendingChanges.capo = normalizeCapo(capo)
  }

  /** The number what is chosen for a section is kept under */
  #place(sectionIndex: number): number {
    return this._song.parsed.sections[sectionIndex]?.place ?? sectionIndex
  }

  getSectionState(sectionIndex: number): SectionState {
    const place = this.#place(sectionIndex)
    // Return pending change if it exists
    if (this._pendingChanges.sectionStates[place]) {
      return this._pendingChanges.sectionStates[place]
    }

    // Load from song-user-prefs
    const prefs = getSongUserPrefs(this._song.id, this._spaceId)
    if (prefs?.sectionDefaults?.[place.toString()]) {
      return prefs.sectionDefaults[place.toString()]
    }

    // Return app defaults
    return {
      hideMode: 'none',
      isCollapsed: false,
      isHidden: false,
    }
  }

  setSectionState(sectionIndex: number, state: Partial<SectionState>): void {
    this._pendingChanges.sectionStates[this.#place(sectionIndex)] = {
      ...this.getSectionState(sectionIndex),
      ...state,
    }
  }

  // ==================== Persistence ====================

  async save(): Promise<void> {
    // Save key and tempo to database
    if (this._pendingChanges.key !== null || this._pendingChanges.tempo !== null) {
      const { key, tempo } = this._pendingChanges
      // (the song as it is stored now: a sync may have saved it since it was loaded)
      const saved = await this._db.updateSong(this._song.uuid, song => {
        if (key !== null) song.key = key
        if (tempo !== null) song.tempo = tempo
        song.modifiedDate = new Date().toISOString()
      })
      if (saved) {
        if (key !== null) this._song.key = key
        if (tempo !== null) this._song.tempo = tempo
      }
    }

    // Save section states to song-user-prefs (not the capo: see above)
    const prefsToSave: SongUserPrefs = {}

    if (Object.keys(this._pendingChanges.sectionStates).length > 0) {
      // Merge with existing section defaults
      const existingPrefs = getSongUserPrefs(this._song.id, this._spaceId)
      const existingSections = existingPrefs?.sectionDefaults || {}

      const sectionDefaults: Record<string, SectionState> = { ...existingSections }

      for (const [place, state] of Object.entries(this._pendingChanges.sectionStates)) {
        sectionDefaults[place] = state
      }
      prefsToSave.sectionDefaults = sectionDefaults
    }

    if (Object.keys(prefsToSave).length > 0) {
      saveSongUserPrefs(this._song.id, this._spaceId, prefsToSave)
    }

    // Clear pending changes (the capo stays, being tried out)
    this._pendingChanges = {
      key: null,
      tempo: null,
      capo: this._pendingChanges.capo,
      sectionStates: {},
    }
  }

  async reset(): Promise<void> {
    // Reset key and tempo to original values
    this._pendingChanges.key = this.getOriginalKey() ?? null
    this._pendingChanges.tempo = this.getOriginalTempo() ?? null

    // Clear section states from song-user-prefs, and take the capo off
    clearSongUserPrefs(this._song.id, this._spaceId)
    this._pendingChanges.capo = 0
    this._pendingChanges.sectionStates = {}

    // Save the reset state
    await this.save()
  }
}
