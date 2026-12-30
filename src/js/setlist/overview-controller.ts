/**
 * The setlist page's overview: its <setlist-overview>, and its edit mode, in which the songs are
 * reordered by dragging (OverviewReorder) and their keys changed, and songs are added
 * and removed. What a change does to the setlist is the page's (OverviewHost); this is where the
 * overview's events are heard, and its edit mode kept.
 */
import {
  OverviewAddSongEvent,
  OverviewNoteEvent,
  OverviewSongClickEvent,
  OverviewSongDeleteEvent,
  OverviewSongKeyChangeEvent,
  type SetlistOverview,
} from '../../components/setlist-overview.ts'
import type { AccessController } from './access-controller.ts'
import type { DetailsController } from './details-controller.ts'
import { OverviewReorder } from './overview-reorder.ts'
import type { RuntimeSong } from './runtime-songs.ts'

/** What the overview asks of the page it is in */
export interface OverviewHost {
  readonly root: HTMLElement
  readonly songs: RuntimeSong[]
  /** Whether the person using the device may change the setlist for everyone (and so may reorder it) */
  readonly access: Pick<AccessController, 'mayControl'>
  /** The space the setlist is in */
  spaceId(): string
  readonly sections: { applyAll(): void }
  readonly header: { refresh(): void }
  /** Show a song (or the overview, -1) */
  navigateTo(index: number): void
  /** Ask whether to take a song out of the setlist, and do */
  showDeleteSongConfirmation(index: number, song: RuntimeSong): Promise<void>
  /** Offer songs to add */
  addSong(): Promise<void>
  /** The leader's note on the whole setlist, '' for none; and write it */
  readonly details: Pick<DetailsController, 'note' | 'editNote'>
  changeSongKeyInSetlist(index: number, key: string): Promise<void>
  moveSong(from: number, to: number): Promise<void>
}

export class OverviewController {
  host: OverviewHost
  /** The overview being shown, once the setlist has been */
  component: SetlistOverview | null = null
  /** Whether the overview is in edit mode */
  editMode = false
  reorder: OverviewReorder
  /** Ends the listening to the overview being shown */
  #listening: AbortController | null = null

  constructor(host: OverviewHost) {
    this.host = host
    this.reorder = new OverviewReorder({
      root: host.root,
      isEnabled: () => this.editMode && host.access.mayControl,
      onMove: (from, to) => host.moveSong(from, to),
    })
  }

  /** A new overview for these songs, listened to (in place of the one before) */
  create(songs: RuntimeSong[]): SetlistOverview {
    const component = document.createElement('setlist-overview')
    component.songs = songs
    component.note = this.host.details.note
    component.editMode = this.editMode
    component.controls = this.host.access.mayControl
    component.spaceId = this.host.spaceId()
    this.attach(component)
    return component
  }

  /** Listen to this overview, and no longer to the one before; null when there is none */
  attach(component: SetlistOverview | null) {
    this.#listening?.abort()
    this.#listening = null
    this.component = component
    if (!component) return

    this.#listening = new AbortController()
    const { signal } = this.#listening
    const { host } = this
    component.addEventListener(
      OverviewSongClickEvent.type,
      ({ index }) => {
        if (typeof index === 'number') host.navigateTo(index)
      },
      { signal }
    )
    component.addEventListener(
      OverviewSongDeleteEvent.type,
      ({ index }) => {
        if (typeof index === 'number' && host.songs[index]) {
          void host.showDeleteSongConfirmation(index, host.songs[index])
        }
      },
      { signal }
    )
    component.addEventListener(OverviewAddSongEvent.type, () => void host.addSong(), { signal })
    component.addEventListener(OverviewNoteEvent.type, () => void host.details.editNote(), {
      signal,
    })
    component.addEventListener(
      OverviewSongKeyChangeEvent.type,
      ({ index, key }) => {
        if (typeof index === 'number' && key) void host.changeSongKeyInSetlist(index, key)
      },
      { signal }
    )
  }

  /**
   * The songs changed (moved, re-rendered, a key or tempo changed): show them. The page changes its
   * songs in place, and a <song-card> is drawn again only when it is given another object than the
   * one it has (Lit compares by identity), so each card is given a copy of its song.
   */
  refreshSongs() {
    if (this.component) this.component.songs = this.host.songs.map(song => ({ ...song }))
  }

  /** The note on the setlist changed: show it */
  refreshNote() {
    if (this.component) this.component.note = this.host.details.note
  }

  toggleEditMode() {
    this.setEditMode(!this.editMode)
  }

  /** Turn edit mode on or off: the header's toggle, the overview, dragging, and the sections show it */
  setEditMode(enabled: boolean) {
    if (this.editMode === enabled) return
    this.editMode = enabled

    this.host.header.refresh()
    if (this.component) this.component.editMode = enabled
    // (songs are dragged only in edit mode)
    if (enabled) this.reorder.enable()
    else this.reorder.disable()

    this.host.sections.applyAll()
  }

  /** The overview was drawn again: dragging works again if it is in edit mode */
  resume() {
    if (this.editMode) this.reorder.enable()
  }

  /** The page is left: stop listening, and any drag in progress */
  dispose() {
    this.reorder.disable()
    this.attach(null)
  }
}
