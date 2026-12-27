/**
 * How each part of each song of a setlist is shown (hidden, collapsed, chords only...): the
 * user's own choices in this setlist, then their defaults. A section
 * the leader's structure does not sing is hidden, until the person shows it. Gives each
 * <song-display> the states of its sections, hears what is pressed in them, and keeps what is changed (through
 * the page, which saves it with the setlist's capos: see local-state.ts).
 */

import type { SongDisplay } from '../../components/song-display.ts'
import { SectionActionEvent } from '../../components/song-section.ts'
import type { ChartSection, SectionState } from '../data-types.ts'
import { openModeOf } from '../section-content.ts'
import { afterAction, SHOWN, type SongShown } from '../section-rules.ts'
import { showSongAs, songShownAs } from '../song-shown.ts'
import { sungOrderOf } from '../sung-order.ts'
import { isEditMode } from './edit-mode-ui.ts'
import type { SectionStates } from './local-state.ts'
import type { RuntimeSong } from './runtime-songs.ts'
import { startsAs } from './section-defaults.ts'

/** What the controller asks of the page it is in */
export interface SectionHost {
  readonly root: HTMLElement
  readonly songs: RuntimeSong[]
  /** Keep the section states (and the capos) on this device */
  saveState(): void
}

export class SectionController {
  host: SectionHost
  /** The states that differ from the defaults, by song index then the number each section is kept under (`#place`) */
  states: SectionStates = {}

  constructor(host: SectionHost) {
    this.host = host
  }

  #sectionsOf(songIndex: number): ChartSection[] {
    return this.host.songs[songIndex]?.parsed?.sections ?? []
  }

  /** The number a section is kept under: its place in the chart, or on the lead sheet the chart was made from (`ChartSection.place`) */
  #place(songIndex: number, sectionIndex: number): number {
    return this.#sectionsOf(songIndex)[sectionIndex]?.place ?? sectionIndex
  }

  /** Whether the leader's structure for this setlist leaves a section out (docs/RECONCILE.md, "Drawn as the leader has it") */
  #notSung(songIndex: number, sectionIndex: number): boolean {
    const song = this.host.songs[songIndex]
    return Boolean(song?.parsed && sungOrderOf(song)?.notSung.includes(sectionIndex))
  }

  // ==================== What the states are ====================

  /** How a section is shown on the screen: as the person has it, and hidden where it is not sung, unless they have shown it */
  resolve(songIndex: number, sectionIndex: number): SectionState {
    const state = this.choiceFor(songIndex, sectionIndex)
    return !state.showsNotSung && this.#notSung(songIndex, sectionIndex)
      ? { ...state, isHidden: true }
      : state
  }

  /** How the person has a section, whether it is sung or not: what is kept, and never what the leader's structure hides */
  choiceFor(songIndex: number, sectionIndex: number): SectionState {
    const section = this.#sectionsOf(songIndex)[sectionIndex]
    // Their choice in this setlist, field by field, over what they have for every section
    return {
      ...(section ? startsAs(section) : SHOWN),
      ...this.states[songIndex]?.[this.#place(songIndex, sectionIndex)],
    }
  }

  /** How each section of a song is shown, for its <song-display> */
  statesOf(songIndex: number): SectionState[] {
    return this.#sectionsOf(songIndex).map((_, index) => this.resolve(songIndex, index))
  }

  /** How the whole song is shown, if its parts agree ('' when they differ) */
  songDisplay(songIndex: number): SongShown | '' {
    return songShownAs(this.#sectionsOf(songIndex), this.statesOf(songIndex))
  }

  // ==================== Showing them ====================

  /** Have a song shown as its states say, and in edit mode or not, if it is drawn: resolves once it is */
  async show(songIndex: number): Promise<void> {
    const display = this.host.root.querySelector<SongDisplay>(`#song-${songIndex} song-display`)
    if (!display) return
    display.sectionStates = this.statesOf(songIndex)
    display.editMode = isEditMode()
    await display.updateComplete
  }

  /** The same, of every song that is drawn */
  async applyAll(): Promise<void> {
    await Promise.all(this.host.songs.map((_, index) => this.show(index)))
  }

  // ==================== Changing them ====================

  /** Show the whole song as its lyrics, its chords, or both, but for the parts that are hidden */
  async setSongDisplay(songIndex: number, display: SongShown): Promise<void> {
    const before = this.statesOf(songIndex)
    const after = showSongAs(this.#sectionsOf(songIndex), before, display)
    for (const [index, state] of after.entries())
      if (state !== before[index]) this.#keep(songIndex, index, state)
    this.host.saveState()
    await this.show(songIndex)
  }

  /** One of a section's controls was used: what it does is the same in the library (section-rules.ts); here it is kept */
  async act(songIndex: number, sectionIndex: number, action: string): Promise<void> {
    const section = this.#sectionsOf(songIndex)[sectionIndex]
    if (!section) return
    const facts = { openMode: openModeOf(section), notSung: this.#notSung(songIndex, sectionIndex) }
    this.#keep(
      songIndex,
      sectionIndex,
      afterAction(this.choiceFor(songIndex, sectionIndex), action, facts)
    )
    this.host.saveState()
    await this.show(songIndex)
  }

  #keep(songIndex: number, sectionIndex: number, state: SectionState) {
    this.states[songIndex] ??= {}
    this.states[songIndex][this.#place(songIndex, sectionIndex)] = state
  }

  /** (the same listener each time, so that a page that starts again hears each press once) */
  readonly #acted = ({ songIndex, sectionIndex, action }: SectionActionEvent) =>
    void this.act(songIndex, sectionIndex, action)

  listen() {
    this.host.root
      .querySelector<HTMLElement>('.song-container')
      ?.addEventListener(SectionActionEvent.type, this.#acted)
  }
}
