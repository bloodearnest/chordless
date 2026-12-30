/**
 * Who a change to the setlist is for (docs/PERSONAL_LAYER.md, "Who controls a setlist"): everyone who has it, or the person alone. Someone who may
 * change it, but does not lead it, is asked before a change that everyone would have.
 */
import type { EditScope, EditScopeDialog } from '../../components/edit-scope-dialog.ts'
import { canShareAnnotations } from '../annotations/store.ts'
import type { Setlist, SetlistEntry, Space } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { leaderName, resolvePerson } from '../spaces/leaders.ts'
import { whoIsHere } from '../spaces/people.ts'
import { t } from '../text.ts'
import { sameSong } from './local-state.ts'
import type { RuntimeSong } from './runtime-songs.ts'
import { type ChangeIsFor, changeIsFor, type Me } from './setlist-control.ts'

/** What the controller asks of the page it is in */
export interface AccessHost {
  readonly root: HTMLElement
  readonly songs: RuntimeSong[]
  /** The song being viewed, -1 for the overview */
  readonly currentSongIndex: number
  readonly currentSetlist: Setlist | undefined
  /** A setlist received by link: it is nobody's here */
  readonly _readOnly: boolean
  /** The page has been left */
  readonly _disposed: boolean
  _database(): ChordlessDB
  _space(): Promise<Space>
}

export class AccessController {
  #host: AccessHost
  /** Who a change is for: everyone, everyone once the person has been asked, or, where they may not change it for everyone, themselves */
  isFor: ChangeIsFor = 'everyone'
  /** Whether the setlist is a team's, which others have too: not one's own (Personal), nor one received by link */
  isTeams = false
  /** The setlist, someone else's, that they said they mean to change for everyone: asked once, while the page is open */
  #agreedFor: string | null = null

  constructor(host: AccessHost) {
    this.#host = host
  }

  /** Whether the person may change the setlist for everyone: its songs, order, keys, tempos and details. It is what the page offers them */
  get mayControl(): boolean {
    return this.isFor !== 'me'
  }

  /** Work out who a change to this setlist is for: when it is shown, and when it or who leads it has changed */
  async settle(setlist: Setlist): Promise<void> {
    const { _readOnly: readOnly } = this.#host
    const space = await this.#host._space()
    const people = await this.#host._database().getAllPeople()
    const isFor = readOnly ? 'me' : changeIsFor(setlist, space, people, await this._me())
    this.isTeams = !readOnly && Boolean(space.team)
    this.isFor = isFor === 'ask' && this.#agreedFor === setlist.id ? 'everyone' : isFor
  }

  /** Who is using the device, as far as who leads the setlist can be told from the people */
  _me(): Promise<Me> {
    return whoIsHere(this.#host._database().spaceId)
  }

  // ==================== Asking ====================

  /**
   * Before a change that could be for everyone, to a setlist someone else leads: ask who it is for. It is asked again each time
   * until the answer is "everyone", which holds for as long as the page is open.
   * @returns 'me' for anyone who may only change it for themselves, with no question; undefined if they closed the question
   */
  async ask({ sharedOnly = false } = {}): Promise<EditScope | undefined> {
    if (this.isFor !== 'ask') return this.isFor
    const { root, currentSetlist } = this.#host
    // (there is one, for it to be somebody else's)
    const setlist = currentSetlist as Setlist
    const people = await this.#host._database().getAllPeople()
    const leader = leaderName(people, setlist.leaderId, setlist.leaderName)
    const dialog = root.querySelector<EditScopeDialog>('#edit-scope-dialog')
    const scope = await dialog?.choose({ leader, sharedOnly })
    if (this.#host._disposed) return undefined
    if (scope === 'everyone') {
      this.#agreedFor = setlist.id
      this.isFor = 'everyone'
    }
    return scope
  }

  /** The same for a change that has no personal form (the order, the setlist's details): whether to make it */
  async askForEveryone(): Promise<boolean> {
    return (await this.ask({ sharedOnly: true })) === 'everyone'
  }

  /**
   * Before a change that everyone would have to the song at `index` (its key, tempo, structure or version, or taking it out):
   * ask, if the setlist is someone else's. Nothing to ask of a song they added for themselves
   * @returns where the song is now (a sync can draw the setlist again while the question is open), or -1 if it is not to be changed
   */
  async agreeToChange(index: number): Promise<number> {
    const song = this.#host.songs[index]
    if (!song || !this.mayChangeSong(song)) return -1
    if (song._setlistEntry.local) return index
    // (with nothing to ask, nothing is waited for that could move it)
    if (this.isFor === 'everyone') return index
    return (await this.askForEveryone()) ? this.placeOf(song._setlistEntry) : -1
  }

  /** The same for the song being viewed, which must still be the one viewed (a leader can move everyone on meanwhile) */
  async agreeToChangeShown(): Promise<boolean> {
    const index = await this.agreeToChange(this.#host.currentSongIndex)
    return index >= 0 && index === this.#host.currentSongIndex
  }

  /** Where the song of this entry is in the setlist now, or -1: a sync can have moved it, or taken it out, while a dialog was open */
  placeOf(entry: SetlistEntry): number {
    return this.#host.songs.findIndex(song => sameSong(song._setlistEntry, entry))
  }

  // ==================== What the page offers ====================

  /** Whether the person may change this song's key, tempo and the rest: they may change the setlist, or added the song for themselves */
  mayChangeSong(song: RuntimeSong | null | undefined): boolean {
    return this.mayControl || Boolean(song?._setlistEntry.local)
  }

  /** Whether a change of this song's key, tempo, structure or variant is one that other people have too: its controls are marked so */
  changesForEveryone(song: RuntimeSong): boolean {
    return this.isTeams && this.mayControl && !song._setlistEntry.local
  }

  /**
   * Whether they can share an annotation on this setlist with everyone (docs/ANNOTATIONS.md). It is not asked about on someone
   * else's setlist: it takes nothing away, and the editor has them choose "Everyone" for it
   */
  async mayShare(): Promise<boolean> {
    return (
      this.mayControl && canShareAnnotations(await this.#host._space(), this.#host.currentSetlist)
    )
  }

  /** Who can change this setlist, for those who cannot */
  async whoControls(): Promise<string> {
    const people = await this.#host._database().getAllPeople()
    const leader = resolvePerson(people, this.#host.currentSetlist?.leaderId)
    return leader ? t('setlist-only-leader', { leader: leader.name }) : t('setlist-only-its-leader')
  }
}
