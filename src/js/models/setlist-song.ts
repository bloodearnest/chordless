import type { LoadedSong, ParsedChart, Setlist, SetlistEntry } from '../data-types.ts'
import { type ChordlessDB, NO_CHANGE } from '../db.ts'
import {
  loadSetlistLocalState,
  loadSongCapo,
  type SongRef,
  sameSong,
  saveSetlistLocalState,
} from '../setlist/local-state.ts'
import { normalizeCapo } from '../utils/capo.ts'

/** Changes made but not yet saved */
interface PendingChanges {
  key: string | null
  /** undefined for no change: null is a change, to no tempo */
  tempo: number | null | undefined
  capo: number | null
}

/**
 * SetlistSong - Song model for setlist view
 *
 * Storage:
 * - Key/Tempo: Explicit snapshots in setlist entry (IndexedDB, synced)
 * - Capo: Setlist localStorage, else 0 (see setlist/local-state.ts, which also keeps the section
 *   states: those are the setlist page's own). A capo is for the song in this setlist only: one
 *   chosen for it in another setlist, or on its library page, is never used here.
 */
export class SetlistSong {
  _songEntry: SetlistEntry
  _canonical: LoadedSong
  _setlistId: string
  _db: ChordlessDB
  _spaceId: string
  _songIndex: number
  _pendingChanges: PendingChanges

  /**
   * @param songEntry - Setlist song entry (from setlist.songs[])
   * @param canonicalSong - Canonical song data with parsed content
   * @param setlistId - Setlist ID
   * @param db - Database instance
   * @param spaceId - Space ID
   * @param songIndex - Index of this song in the setlist
   */
  constructor(
    songEntry: SetlistEntry,
    canonicalSong: LoadedSong,
    setlistId: string,
    db: ChordlessDB,
    spaceId: string,
    songIndex = 0
  ) {
    this._songEntry = songEntry
    this._canonical = canonicalSong
    this._setlistId = setlistId
    this._db = db
    this._spaceId = spaceId
    this._songIndex = songIndex

    // In-memory state for changes before save
    this._pendingChanges = {
      key: null,
      tempo: undefined,
      capo: null,
    }
  }

  // ==================== Core Properties ====================

  get id(): string {
    return this._songEntry.songId
  }

  get uuid(): string {
    return this._canonical.uuid
  }

  get title(): string {
    return this._canonical.title || 'Untitled'
  }

  get artist(): string | null {
    return this._canonical.author || this._canonical.artist || null
  }

  get parsed(): ParsedChart {
    return this._canonical.parsed
  }

  // ==================== Mutable Properties ====================

  getKey(): string | null | undefined {
    // Return pending change if it exists, otherwise entry's explicit key
    if (this._pendingChanges.key !== null) {
      return this._pendingChanges.key
    }
    return this._songEntry.key
  }

  setKey(key: string): void {
    this._pendingChanges.key = key
  }

  getOriginalKey(): string | null | undefined {
    return this._canonical.originalKey || this._canonical.key
  }

  getTempo(): number | null | undefined {
    // Return pending change if it exists, otherwise entry's explicit tempo
    if (this._pendingChanges.tempo !== undefined) {
      return this._pendingChanges.tempo
    }
    return this._songEntry.tempo
  }

  /** null for none: a song that says no tempo has none */
  setTempo(tempo: number | null): void {
    this._pendingChanges.tempo = tempo
  }

  getOriginalTempo(): number | null | undefined {
    return this._canonical.originalTempo || this._canonical.tempo
  }

  getCapo(): number {
    // Return pending change if it exists
    if (this._pendingChanges.capo !== null) {
      return this._pendingChanges.capo
    }

    // The capo this device kept for the song in this setlist, else none
    const kept = loadSongCapo(this._setlistId, this._songEntry, this._songIndex)
    return kept === undefined ? 0 : normalizeCapo(kept)
  }

  setCapo(capo: number | string): void {
    this._pendingChanges.capo = normalizeCapo(capo)
  }

  // ==================== Persistence ====================

  /** Keep this song's capo on this device (none: forget it), among those of the setlist's songs as stored */
  async _keepCapo(capo: number | undefined): Promise<void> {
    const stored = (await this._db.getSetlist(this._setlistId))?.songs ?? []
    // (the songs as the page has them, if the setlist has moved on: the capo is for this song)
    const here = stored.findIndex(entry => sameSong(entry, this._songEntry))
    const songs: SongRef[] = here >= 0 ? stored : [this._songEntry]
    const index = Math.max(here, 0)
    const state = loadSetlistLocalState(this._setlistId, songs)
    if (capo === undefined) delete state.capoValues[index]
    else state.capoValues[index] = capo
    saveSetlistLocalState(this._setlistId, state, songs)
  }

  /** @returns the setlist as it is stored now, if this changed it (a capo is kept beside it, on this device) */
  async save(): Promise<Setlist | undefined> {
    let saved: Setlist | undefined
    // Save key and tempo to setlist entry in IndexedDB
    if (this._pendingChanges.key !== null || this._pendingChanges.tempo !== undefined) {
      const { key, tempo } = this._pendingChanges
      // (the setlist as it is stored now: a sync may have saved it since this song was loaded)
      saved = await this._db.updateSetlist(this._setlistId, setlist => {
        const entry = setlist.songs[this._songIndex]
        if (!sameSong(entry, this._songEntry)) return NO_CHANGE
        if (key !== null) entry.key = key
        if (tempo !== undefined) entry.tempo = tempo
      })
      const stored = saved?.songs[this._songIndex]
      if (stored) {
        // (an older entry is given its song's uuid when saved: what is kept for it goes by that from now)
        this._songEntry.songUuid ??= stored.songUuid
        if (key !== null) this._songEntry.key = key
        if (tempo !== undefined) this._songEntry.tempo = tempo
      }
    }

    // Save the capo to the setlist's local state
    if (this._pendingChanges.capo !== null) {
      await this._keepCapo(this._pendingChanges.capo)
    }

    // Clear pending changes
    this._pendingChanges = {
      key: null,
      tempo: undefined,
      capo: null,
    }
    return saved
  }

  async reset(): Promise<void> {
    // Reset key and tempo to original from canonical song
    this._pendingChanges.key = this.getOriginalKey() ?? null
    this._pendingChanges.tempo = this.getOriginalTempo() ?? null

    // Forget the capo this device kept for the song
    await this._keepCapo(undefined)

    this._pendingChanges.capo = 0

    // Save the reset state
    await this.save()
  }
}
