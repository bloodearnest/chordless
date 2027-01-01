/**
 * Which version of a song the setlist plays (docs/SONG_VERSIONS.md): choosing another, playing what the library has in place of one that was
 * deleted, and undoing it. The setlist is changed where it is stored, and the song is drawn again where it is, so edit mode, and the song in
 * view, stay.
 */
import type { SongVersionDialog } from '../../components/song-version-dialog.ts'
import type { Setlist, SetlistEntry, Space } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { findSongs } from '../library/song-choice.ts'
import { getLibrarySongs } from '../library/song-read.ts'
import { entryPlaying, namesOf } from '../library/song-versions.ts'
import { mayEditCharts } from '../spaces/team-roles.ts'
import { t } from '../text.ts'
import { toast } from '../toast.ts'
import { errorMessage } from '../utils/errors.ts'
import type { AccessController } from './access-controller.ts'
import { sameSong } from './local-state.ts'
import type { RuntimeSong } from './runtime-songs.ts'

/** What the controller asks of the page it is in */
export interface VersionsHost {
  readonly root: HTMLElement
  readonly songs: RuntimeSong[]
  readonly currentSetlist: Setlist | undefined
  readonly currentSongIndex: number
  /** The page has been left */
  readonly _disposed: boolean
  readonly access: Pick<AccessController, 'mayChangeSong' | 'agreeToChange' | 'placeOf'>
  _database(): ChordlessDB
  _space(): Promise<Space>
  /** Send what was changed here, and wait for it */
  syncNow(): Promise<void>
  /** Keep what is set for the songs on this device */
  saveState(): void
  /** Change the song at `index`, in the setlist as it is stored */
  changeEntry(
    index: number,
    change: (entry: SetlistEntry) => void,
    rerender: boolean
  ): Promise<void>
  /** Draw the song at `index` again from another entry */
  replaceSong(index: number, entry: SetlistEntry): Promise<void>
}

/** What came of having the setlist play an edited chart */
export interface EditPlayed {
  said: string
  /** Have it play what it did: none where nothing was changed */
  undo?: () => Promise<void>
}

export class VersionsController {
  #host: VersionsHost

  constructor(host: VersionsHost) {
    this.#host = host
  }

  /**
   * Ask which version the setlist is to play, whoever may change the song. `songId` is the song to choose from, where the setlist's own
   * was deleted and came again as another. Whoever may edit the library's charts is offered that there too
   */
  async choose(index: number, songId = this.#host.songs[index]?.songId): Promise<void> {
    const song = this.#host.songs[index]
    const dialog = this.#host.root.querySelector<SongVersionDialog>('#song-version-dialog')
    if (!song || !dialog || !this.#host.access.mayChangeSong(song)) return
    const db = this.#host._database()
    // (an older entry names the song alone: the version shown for it is the one it plays)
    const playing = song._canonicalSong.uuid
    try {
      const versions = await getLibrarySongs(db, {
        withLastUsage: true,
        allVersions: true,
        songId,
      })
      const [choice] = findSongs(versions)
      if (!choice) return
      const space = await this.#host._space()
      const edits =
        mayEditCharts(space) && versions.some(({ uuid, missing }) => uuid === playing && !missing)
      const edit = edits ? (space.team ? 'everyone' : 'me') : undefined
      const chosen = await dialog.choose(choice, db, edit ? { playing, edit } : { playing })
      if (!chosen || chosen.uuid === playing) return
      await this.#playInstead(song, chosen.uuid)
    } catch (error) {
      this.#failed(error, () => this.choose(this.#host.songs.indexOf(song), songId))
    }
  }

  /** Play what the library has in place of a song that was deleted from it */
  async replaceDeleted(index: number, uuid: string): Promise<void> {
    const song = this.#host.songs[index]
    if (!song || !this.#host.access.mayChangeSong(song)) return
    try {
      await this.#playInstead(song, uuid)
    } catch (error) {
      this.#failed(error, () => this.replaceDeleted(this.#host.songs.indexOf(song), uuid))
    }
  }

  #failed(error: unknown, again: () => Promise<void>): void {
    console.error('Error changing the version of a song:', error)
    toast(t('toast-setlist-version-failed'), {
      kind: 'error',
      details: errorMessage(error),
      action: { label: t('action-try-again'), run: () => void again() },
    })
  }

  /** Have the setlist play another in place of a song's, once it is agreed whom the change is for, with a way to undo it */
  async #playInstead(song: RuntimeSong, uuid: string): Promise<void> {
    const { access } = this.#host
    const { _setlistEntry: entry } = song
    const db = this.#host._database()
    const playing = song._canonicalSong.uuid
    const [was, now] = await Promise.all([db.getSong(playing), db.getSong(uuid)])
    if (!now) return
    const names = await namesOf(db, await db.getSongVersions(now.id, { includeDeleted: true }))
    const version = names(now).said
    // (a version made here has not entered the shared church library: nobody else could open it)
    if (!entry.local && !now.version && (await this.#host._space()).team?.churchId) {
      toast(t('toast-setlist-version-not-in-library', { version }))
      return
    }
    if ((await access.agreeToChange(access.placeOf(entry))) < 0) return
    // (a structure is of the sections of the version it was set on)
    const { structure: _structure, ...next } = entryPlaying(entry, was ?? now, now)
    const changed = await this.#play(entry, stored => {
      const { songUuid, songId, key, tempo } = next
      Object.assign(stored, { songUuid, songId, key, tempo })
      delete stored.structure
    })
    if (!changed) return
    // (the song's own `title` says "(Deleted)" of one that was)
    toast(t('toast-setlist-version-changed', { title: now.title, version }), {
      action: { label: t('action-undo'), run: () => void this.#undo(entry, next) },
    })
  }

  /** Have the setlist play the version it did; a key, tempo or structure set since is kept */
  async #undo(before: SetlistEntry, after: SetlistEntry): Promise<void> {
    try {
      await this.#play(after, stored => {
        stored.songUuid = before.songUuid
        stored.songId = before.songId
        if (stored.key === after.key) stored.key = before.key
        if (stored.tempo === after.tempo) stored.tempo = before.tempo
        const { structure } = stored
        // (none, or the one it was given with the version)
        if (before.structure && JSON.stringify(structure) === JSON.stringify(after.structure))
          stored.structure = before.structure
      })
    } catch (error) {
      console.error('Error undoing the version of a song:', error)
      toast(t('toast-setlist-version-failed'), { kind: 'error', details: errorMessage(error) })
    }
  }

  /**
   * A chart was edited in the details of a song of the setlist, and saved as a new version: the song plays that, in the key, tempo and order it
   * had here. A church's version is sent to its library first, as nobody else could open it. Gives what was done, to be said with the saving
   * and undone with it, or null where the setlist is not to change (it is not theirs, or they said no)
   */
  async playEdited(was: string, uuid: string): Promise<EditPlayed | null> {
    const host = this.#host
    const isIt = (song: RuntimeSong | undefined) => song?._setlistEntry.songUuid === was
    const viewed = host.songs[host.currentSongIndex]
    const song = isIt(viewed) ? viewed : host.songs.find(isIt)
    if (!song || !host.access.mayChangeSong(song)) return null
    const { _setlistEntry: entry } = song
    const db = host._database()
    const inChurch = !entry.local && Boolean((await host._space()).team?.churchId)
    if (inChurch && !(await db.getSong(uuid))?.version)
      // (a sync that fails has said so itself)
      await host.syncNow().catch(error => console.warn('Could not send the edited chart:', error))
    const [from, now] = await Promise.all([db.getSong(was), db.getSong(uuid)])
    if (!from || !now) return null
    if (inChurch && !now.version) return { said: t('chart-edit-setlist-waits') }
    if ((await host.access.agreeToChange(host.access.placeOf(entry))) < 0) return null
    const { stepsOnto } = await import('../library/edited-chart.ts')
    const steps = entry.structure && stepsOnto(entry.structure.steps, from.form, now.form)
    const { structure, ...plays } = entryPlaying(entry, from, now)
    const next: SetlistEntry =
      structure && steps ? { ...plays, structure: { ...structure, steps, from: 'chart' } } : plays
    const changed = await this.#play(entry, stored => {
      const { songUuid, songId, key, tempo } = next
      Object.assign(stored, { songUuid, songId, key, tempo })
      delete stored.structure
      if (next.structure) stored.structure = next.structure
    })
    if (!changed) return null
    return { said: t('chart-edit-setlist-plays'), undo: () => this.#undo(entry, next) }
  }

  /** Change which version the song of this entry is, wherever it now is in the setlist, and draw that song again; whether it was changed */
  async #play(entry: SetlistEntry, change: (entry: SetlistEntry) => void): Promise<boolean> {
    const host = this.#host
    // (as it is stored: a page left while the song was being drawn has the entry from before)
    const { songs } = host.currentSetlist as Setlist
    const index = songs.findIndex(stored => sameSong(stored, entry))
    const song = host.songs[index]
    if (!song) return false
    // (what is kept on this device is read again below)
    if (!host._disposed) host.saveState()
    await host.changeEntry(index, change, false)
    const saved = host.currentSetlist?.songs[index]
    // (a page that was left has only to save it; and one drawn again meanwhile has it already)
    if (host._disposed || host.songs[index] !== song) return true
    if (!saved || saved.songUuid === song._setlistEntry.songUuid) return false
    await host.replaceSong(index, saved)
    return true
  }
}
