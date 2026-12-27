/**
 * How each part of each song of a setlist is shown (hidden, collapsed, chords only...): the
 * user's own choices in this setlist, then their choices for the song, then their defaults. A section
 * the leader's structure does not sing is hidden, until the person shows it. Finds
 * the song-section elements, shows them, and keeps what is changed (through the page, which
 * saves it with the setlist's capos: see local-state.ts).
 */

import type { SongDisplay } from '../../components/song-display.ts'
import {
  SectionActionEvent,
  SectionToggleEvent,
  type SongSection,
} from '../../components/song-section.ts'
import type { HideMode, SectionState } from '../data-types.ts'
import { getSectionDefaults } from '../preferences.ts'
import { getSongUserPrefs } from '../song-user-prefs.ts'
import { sungOrderOf } from '../sung-order.ts'
import { isEditMode } from './edit-mode-ui.ts'
import type { SectionStates } from './local-state.ts'
import type { RuntimeSong } from './runtime-songs.ts'
import { defaultHideMode, sectionLabel } from './section-defaults.ts'

/** What the controller asks of the page it is in */
export interface SectionHost {
  readonly root: HTMLElement
  readonly songs: RuntimeSong[]
  spaceId(): string
  /** Keep the section states (and the capos) on this device */
  saveState(): void
}

export class SectionController {
  host: SectionHost
  /** The states that differ from the defaults, by song index then the number each section is kept under (`#place`) */
  states: SectionStates = {}
  #actionHandler?: (event: SectionActionEvent) => void
  #toggleHandler?: (event: SectionToggleEvent) => void

  constructor(host: SectionHost) {
    this.host = host
  }

  /** The number a section is kept under: its place in the chart, or on the lead sheet the chart was made from (`ChartSection.place`) */
  #place(songIndex: number, sectionIndex: number): number {
    return this.host.songs?.[songIndex]?.parsed?.sections[sectionIndex]?.place ?? sectionIndex
  }

  applyAll(root: ParentNode = this.host.root) {
    const editing = isEditMode()

    // Find all song-section elements, including those inside song-display shadow DOMs
    const sections: SongSection[] = []

    // First, get any song-sections directly in the root
    sections.push(...root.querySelectorAll('song-section'))

    // Then, query into song-display shadow roots
    const songDisplays = root.querySelectorAll('song-display')
    songDisplays.forEach(songDisplay => {
      if (songDisplay.shadowRoot) {
        sections.push(...songDisplay.shadowRoot.querySelectorAll('song-section'))
      }
    })

    sections.forEach(section => {
      const songIndex = Number(section.getAttribute('song-index'))
      const sectionIndex = Number(section.getAttribute('section-index'))
      if (Number.isNaN(songIndex) || Number.isNaN(sectionIndex)) {
        return
      }
      const state = this.resolve(songIndex, sectionIndex, section)
      // Apply state via reactive properties
      section.hideMode = state.hideMode
      section.isCollapsed = state.isCollapsed
      section.isHidden = state.isHidden
      section.editMode = editing
    })
  }

  find(songIndex: number, sectionIndex: number): SongSection | null {
    // First try direct query (in case not in shadow DOM)
    let section: SongSection | null = this.host.root.querySelector<SongSection>(
      `song-section[song-index="${songIndex}"][section-index="${sectionIndex}"]`
    )
    if (section) return section

    // Query into song-display shadow roots
    const songDisplays = this.host.root.querySelectorAll<SongDisplay>('song-display')
    for (const songDisplay of songDisplays) {
      if (songDisplay.shadowRoot) {
        section = songDisplay.shadowRoot.querySelector<SongSection>(
          `song-section[song-index="${songIndex}"][section-index="${sectionIndex}"]`
        )
        if (section) return section
      }
    }

    return null
  }

  /** Whether the leader's structure for this setlist leaves a section out (docs/RECONCILE.md, "Drawn as the leader has it") */
  #notSung(songIndex: number, sectionIndex: number): boolean {
    const song = this.host.songs?.[songIndex]
    return Boolean(song?.parsed && sungOrderOf(song)?.notSung.includes(sectionIndex))
  }

  /** How a section is shown on the screen: as the person has it, and hidden where it is not sung, unless they have shown it */
  resolve(
    songIndex: number,
    sectionIndex: number,
    sectionElement: SongSection | null = null
  ): SectionState {
    const state = this.choiceFor(songIndex, sectionIndex, sectionElement)
    return !state.showsNotSung && this.#notSung(songIndex, sectionIndex)
      ? { ...state, isHidden: true }
      : state
  }

  /** How the person has a section, whether it is sung or not: what is kept, and never what the leader's structure hides */
  choiceFor(
    songIndex: number,
    sectionIndex: number,
    sectionElement: SongSection | null = null
  ): SectionState {
    // Priority 1: Setlist state override (explicit per-setlist override)
    const overridesForSong = this.states[songIndex] || {}
    const override = overridesForSong[this.#place(songIndex, sectionIndex)] || null

    // Priority 2: Song user prefs (user's defaults for this song)
    const songUserPrefsDefaults = this.userDefaults(songIndex, sectionIndex)

    // Priority 3: Global section defaults & app defaults
    const appDefaults = {
      hideMode: this.defaultHideModeFor(sectionElement, songIndex, sectionIndex),
      isCollapsed: false,
      isHidden: false,
    }

    // Merge priorities, field by field
    return { ...appDefaults, ...songUserPrefsDefaults, ...override }
  }

  userDefaults(songIndex: number, sectionIndex: number): SectionState | null {
    // Get song user prefs for this song
    const song = this.host.songs?.[songIndex]
    if (!song) return null

    const songId = song.songId
    if (!songId) return null

    const prefs = getSongUserPrefs(songId, this.host.spaceId())
    if (!prefs?.sectionDefaults) return null

    return prefs.sectionDefaults[this.#place(songIndex, sectionIndex).toString()] || null
  }

  ensureOverride(
    songIndex: number,
    sectionIndex: number,
    sectionElement: SongSection | null = null
  ): SectionState {
    if (!this.states[songIndex]) {
      this.states[songIndex] = {}
    }
    const place = this.#place(songIndex, sectionIndex)
    if (!this.states[songIndex][place]) {
      const { hideMode, isCollapsed, isHidden } = this.choiceFor(
        songIndex,
        sectionIndex,
        sectionElement
      )
      this.states[songIndex][place] = { hideMode, isCollapsed, isHidden }
    }
    return this.states[songIndex][place]
  }

  defaultHideModeFor(
    sectionElement: SongSection | null,
    songIndex: number,
    sectionIndex: number
  ): HideMode {
    if (!sectionElement) {
      sectionElement = this.find(songIndex, sectionIndex)
    }
    return defaultHideMode(
      sectionLabel(sectionElement),
      sectionElement ? sectionElement.getRecommendedHideMode() : 'none',
      getSectionDefaults()
    )
  }

  /** Every part of a song that is drawn: in the page, and in its song-display (a part drawn twice, in a structure, twice) */
  #songSections(songIndex: number): SongSection[] {
    const found = [
      ...this.host.root.querySelectorAll<SongSection>(`song-section[song-index="${songIndex}"]`),
    ]
    for (const display of this.host.root.querySelectorAll('song-display')) {
      /* v8 ignore next -- a song-display has its shadow root as soon as it is made */
      const root = display.shadowRoot ?? display
      found.push(...root.querySelectorAll<SongSection>(`song-section[song-index="${songIndex}"]`))
    }
    return found
  }

  /** The parts of a song that are drawn, with their places in it. A part with only chords or only words has no choice to make */
  #choosable(songIndex: number): { section: SongSection; sectionIndex: number }[] {
    return this.#songSections(songIndex)
      .map(section => ({ section, sectionIndex: Number(section.getAttribute('section-index')) }))
      .filter(
        ({ section, sectionIndex }) =>
          !Number.isNaN(sectionIndex) &&
          section.getRecommendedHideMode() === 'none' &&
          !this.resolve(songIndex, sectionIndex, section).isHidden &&
          !this.resolve(songIndex, sectionIndex, section).isCollapsed
      )
  }

  /**
   * How the whole song is shown, if its parts agree: with the chords hidden (its lyrics), with the lyrics
   * hidden (its chords) or with both; '' when they differ. Parts that are hidden, collapsed or have only
   * chords or only words are not asked.
   */
  songDisplay(songIndex: number): 'lyrics' | 'chords' | 'both' | '' {
    const modes = new Set(
      this.#choosable(songIndex).map(
        ({ section, sectionIndex }) => this.resolve(songIndex, sectionIndex, section).hideMode
      )
    )
    if (modes.size !== 1) return ''
    const [mode] = modes
    return mode === 'chords'
      ? 'lyrics'
      : mode === 'lyrics'
        ? 'chords'
        : mode === 'none'
          ? 'both'
          : ''
  }

  /** The parts of a song that are only chords (an instrumental, an intro) and are not hidden, with their places in it */
  #instrumental(songIndex: number): { section: SongSection; sectionIndex: number }[] {
    return this.#songSections(songIndex)
      .map(section => ({ section, sectionIndex: Number(section.getAttribute('section-index')) }))
      .filter(
        ({ section, sectionIndex }) =>
          !Number.isNaN(sectionIndex) &&
          section.getRecommendedHideMode() === 'lyrics' &&
          !this.resolve(songIndex, sectionIndex, section).isHidden
      )
  }

  /**
   * Show every part of the song (but those hidden, collapsed, or with only words) as its lyrics, its chords, or both.
   * A part with only chords has nothing to show as lyrics, so it is collapsed (as the lyrics-only preference does:
   * `defaultHideMode`), and is opened again, to its chords, for the other two.
   */
  setSongDisplay(songIndex: number, display: 'lyrics' | 'chords' | 'both') {
    const mode: HideMode =
      display === 'lyrics' ? 'chords' : display === 'chords' ? 'lyrics' : 'none'
    for (const { section, sectionIndex } of this.#choosable(songIndex)) {
      this.ensureOverride(songIndex, sectionIndex, section).hideMode = mode
      this.updateDOM(songIndex, sectionIndex)
    }
    const collapse = display === 'lyrics'
    for (const { section, sectionIndex } of this.#instrumental(songIndex)) {
      const state = this.ensureOverride(songIndex, sectionIndex, section)
      state.isCollapsed = collapse
      state.hideMode = collapse ? 'collapse' : 'lyrics'
      this.updateDOM(songIndex, sectionIndex)
    }
    this.host.saveState()
  }

  /** What a part is shown as when it is opened again: all of it, but for one whose words are not the song's (`ChartSection.chordsOnly`) */
  #openMode(section: SongSection | null | undefined): HideMode {
    return section?.chordsOnly ? section.getRecommendedHideMode() : 'none'
  }

  async setHideMode(songIndex: number, sectionIndex: number, mode: string) {
    const component = this.find(songIndex, sectionIndex)
    const state = this.ensureOverride(songIndex, sectionIndex, component)

    if (mode === 'collapse') {
      const details = component?.getDetailsElement()
      if (details) {
        this.animateToggle(songIndex, sectionIndex, details)
      }
      return
    }

    const explicitShowMap: Record<string, HideMode> = {
      'show-all': 'none',
      'show-lyrics': 'chords',
      'show-chords': 'lyrics',
      'show-melody': 'melody',
      'show-none': 'hide',
    }
    const mappedMode = (explicitShowMap[mode] || mode) as HideMode
    const isExplicit = Boolean(explicitShowMap[mode])
    const notSung = this.#notSung(songIndex, sectionIndex)
    const wasHidden = this.resolve(songIndex, sectionIndex, component).isHidden

    if (mappedMode === 'hide') {
      if (notSung && !wasHidden) {
        // (hidden as it is not sung, and not by the person: it is there again once the leader has it sung)
        delete state.showsNotSung
      } else if (notSung && !isExplicit) {
        state.showsNotSung = true
        state.isHidden = false
        if (state.hideMode === 'hide') state.hideMode = this.#openMode(component)
      } else if (notSung) {
        // (hidden already)
      } else if (isExplicit) {
        state.isHidden = true
        state.hideMode = 'hide'
        state.isCollapsed = false
      } else {
        state.isHidden = !state.isHidden
        if (state.isHidden) {
          state.hideMode = 'hide'
          state.isCollapsed = false
        } else {
          state.hideMode = this.#openMode(component)
        }
      }
      this.host.saveState()
      this.updateDOM(songIndex, sectionIndex)
      return
    }

    if (notSung) state.showsNotSung = true
    if (state.isHidden) {
      state.isHidden = false
    }
    if (state.isCollapsed) {
      state.isCollapsed = false
    }

    if (isExplicit || mappedMode === 'none') {
      state.hideMode = mappedMode
    } else {
      state.hideMode = state.hideMode === mappedMode ? 'none' : mappedMode
    }
    this.host.saveState()
    this.updateDOM(songIndex, sectionIndex)
  }

  async animateToggle(songIndex: number, sectionIndex: number, details: HTMLDetailsElement) {
    const state = this.ensureOverride(songIndex, sectionIndex)
    /** Every place it is drawn, the one that moves too: they show the same whichever was pressed */
    const follow = () => {
      for (const section of this.#songSections(songIndex)) {
        if (section.sectionIndex !== sectionIndex) continue
        section.hideMode = state.hideMode
        section.isCollapsed = state.isCollapsed
      }
    }
    const content = details.querySelector<HTMLElement>('.section-content')
    const wrapper = details.closest<HTMLElement>('.song-section-wrapper') || details
    if (!content) return

    const editing = isEditMode()

    // Determine if we're opening or closing based on current state
    const isCurrentlyCollapsed = state.isCollapsed
    const isOpening = isCurrentlyCollapsed

    if (isOpening) {
      // Opening: update state first
      state.isCollapsed = false
      state.hideMode = this.#openMode(this.find(songIndex, sectionIndex))
      this.host.saveState()
      follow()

      // Update wrapper classes
      wrapper.classList.remove('section-collapsed')

      // In normal mode, open details; in edit mode it's always open
      if (!editing) {
        details.open = true
      }

      // Get the natural height
      const startHeight = 0
      const endHeight = content.scrollHeight

      // Animate from 0 to full height
      content.style.height = `${startHeight}px`
      content.style.overflow = 'hidden'

      requestAnimationFrame(() => {
        content.style.transition = 'height 0.35s cubic-bezier(0.4, 0, 0.2, 1)'
        content.style.height = `${endHeight}px`

        // Clean up after animation
        setTimeout(() => {
          content.style.height = ''
          content.style.overflow = ''
          content.style.transition = ''
        }, 350)
      })
    } else {
      // Closing: animate first, then update state
      const startHeight = content.scrollHeight
      const endHeight = 0

      // Set explicit height
      content.style.height = `${startHeight}px`
      content.style.overflow = 'hidden'

      requestAnimationFrame(() => {
        content.style.transition = 'height 0.35s cubic-bezier(0.4, 0, 0.2, 1)'
        content.style.height = `${endHeight}px`

        // After animation completes, update state
        setTimeout(async () => {
          state.isCollapsed = true
          state.hideMode = 'collapse'
          this.host.saveState()
          follow()

          // Update wrapper classes (adds section-collapsed)
          wrapper.classList.add('section-collapsed')

          // In normal mode, close details; in edit mode keep it open
          if (!editing) {
            details.open = false
          }

          content.style.height = ''
          content.style.overflow = ''
          content.style.transition = ''
        }, 350)
      })
    }
  }

  updateDOM(songIndex: number, sectionIndex: number) {
    // (every place it is drawn: a song in its structure's order draws a section sung again later again)
    const components = this.#songSections(songIndex).filter(
      component => component.sectionIndex === sectionIndex
    )
    const first = components[0]
    if (!first) return
    const state = this.resolve(songIndex, sectionIndex, first)
    const editing = isEditMode()
    // Apply state via reactive properties
    for (const component of components) {
      component.hideMode = state.hideMode
      component.isCollapsed = state.isCollapsed
      component.isHidden = state.isHidden
      component.editMode = editing
    }
  }

  listen() {
    const container = this.host.root.querySelector<HTMLElement>('.song-container')
    if (!container) return

    if (!this.#actionHandler) {
      this.#actionHandler = event => {
        const { songIndex, sectionIndex, action } = event
        if (typeof songIndex !== 'number' || typeof sectionIndex !== 'number' || !action) {
          return
        }
        this.setHideMode(songIndex, sectionIndex, action)
      }
      container.addEventListener(SectionActionEvent.type, this.#actionHandler)
    }

    if (!this.#toggleHandler) {
      this.#toggleHandler = event => {
        const { songIndex, sectionIndex } = event
        if (typeof songIndex !== 'number' || typeof sectionIndex !== 'number') {
          return
        }
        // (the one that was pressed, where a part is drawn more than once)
        const pressed = this.#songSections(songIndex).find(each => each === event.composedPath()[0])
        const details = (pressed ?? this.find(songIndex, sectionIndex))?.getDetailsElement()
        if (details) {
          this.animateToggle(songIndex, sectionIndex, details)
        }
      }
      container.addEventListener(SectionToggleEvent.type, this.#toggleHandler)
    }
  }
}
