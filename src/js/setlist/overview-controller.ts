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
import type { OverviewShown, SetlistRow } from '../../components/setlist-row.ts'
import type { AccessController } from './access-controller.ts'
import type { DetailsController } from './details-controller.ts'
import type { InstrumentController } from './instrument-controller.ts'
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
  readonly header: { readonly subheader: string; refresh(): void }
  /** How the person plays the setlist: its tuning and pitch */
  readonly instrument: Pick<InstrumentController, 'onSetlist'>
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
  /** Whether the overview is in edit mode */
  editMode = false
  reorder: OverviewReorder
  /** Its songs, a copy of each (`refreshSongs`) */
  #songs: RuntimeSong[] = []

  constructor(host: OverviewHost) {
    this.host = host
    this.reorder = new OverviewReorder({
      root: host.root,
      isEnabled: () => this.editMode && host.access.mayControl,
      onMove: (from, to) => host.moveSong(from, to),
    })
  }

  /** The overview being shown, once the setlist has been */
  get component(): SetlistOverview | null {
    return this.host.root.querySelector('setlist-overview')
  }

  /** Hear what is pressed in it, for as long as the page is open: from the row, as each setlist that is shown has a new one */
  listen(row: HTMLElement, signal: AbortSignal): void {
    const { host } = this
    row.addEventListener(
      OverviewSongClickEvent.type,
      ({ index }) => {
        if (typeof index === 'number') host.navigateTo(index)
      },
      { signal }
    )
    row.addEventListener(
      OverviewSongDeleteEvent.type,
      ({ index }) => {
        if (typeof index === 'number' && host.songs[index]) {
          void host.showDeleteSongConfirmation(index, host.songs[index])
        }
      },
      { signal }
    )
    row.addEventListener(OverviewAddSongEvent.type, () => void host.addSong(), { signal })
    row.addEventListener(OverviewNoteEvent.type, () => void host.details.editNote(), { signal })
    row.addEventListener(
      OverviewSongKeyChangeEvent.type,
      ({ index, key }) => {
        if (typeof index === 'number' && key) void host.changeSongKeyInSetlist(index, key)
      },
      { signal }
    )
  }

  /** Everything it shows, as the page has it now */
  shown(): OverviewShown {
    const { access, details, header, instrument } = this.host
    return {
      songs: this.#songs,
      note: details.note,
      subheader: header.subheader,
      editMode: this.editMode,
      controls: access.mayControl,
      spaceId: this.host.spaceId(),
      ...instrument.onSetlist(),
    }
  }

  /** Something it shows has changed: what has not draws nothing again */
  refresh(): void {
    if (this.component)
      this.host.root.querySelector<SetlistRow>('setlist-row')?.showOverview(this.shown())
  }

  /**
   * The songs changed (moved, re-rendered, a key or tempo changed): show them. The page changes its
   * songs in place, and a <song-card> is drawn again only when it is given another object than the
   * one it has (Lit compares by identity), so each card is given a copy of its song.
   */
  refreshSongs(): void {
    this.takeSongs()
    this.refresh()
  }

  /** Have the page's songs, to be shown with the next thing that is */
  takeSongs(): void {
    this.#songs = this.host.songs.map(song => ({ ...song }))
  }

  toggleEditMode() {
    this.setEditMode(!this.editMode)
  }

  /** Turn edit mode on or off: the header's toggle, the overview, dragging, and the sections show it */
  setEditMode(enabled: boolean) {
    if (this.editMode === enabled) return
    this.editMode = enabled

    this.host.header.refresh()
    this.refresh()
    // (songs are dragged only in edit mode)
    if (enabled) this.reorder.enable()
    else this.reorder.disable()

    this.host.sections.applyAll()
  }

  /** The overview was drawn again: dragging works again if it is in edit mode */
  resume() {
    if (this.editMode) this.reorder.enable()
  }

  /** The page is left: no drag goes on */
  dispose() {
    this.reorder.disable()
  }
}
