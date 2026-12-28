/**
 * Changing the chords of a setlist's songs on their lead sheets (docs/CHART_EDITOR.md, "Changing chords"): in edit mode the chords of the song in
 * view are in its lines' editor (`AnnotationsController`), and a song with changes that are not saved is drawn with them, in edit mode or not. The asking and the saving are
 * `<chord-editor>`'s, and what the setlist does with a saved variant is the page's.
 */

import type { ChordEditor } from '../../components/chord-editor.ts'
import type { SongContent } from '../../components/song-content.ts'
import type { ChartEditedEvent } from '../chart-edited.ts'
import type { ChordSession } from '../chord-session.ts'
import type { ParsedChart } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import type { TypedChord } from '../line-chords.ts'
import type { ChordProParser } from '../parser.ts'
import type { Score } from '../score.ts'
import type { ChordAt, ShownChords } from '../sheet-chords.ts'
import type { ChordFrame } from '../typed-chord.ts'
import { isEditMode } from './edit-mode-ui.ts'
import { type RuntimeSong, songAsPlayed } from './runtime-songs.ts'

/** What the controller asks of the page it is in */
export interface ChordsHost {
  readonly root: HTMLElement
  readonly songs: RuntimeSong[]
  readonly currentSongIndex: number
  readonly parser: ChordProParser
  _database(): ChordlessDB
  /** Have a song shown as everything is for it now, if it is drawn */
  refreshSong(index: number): Promise<void>
  /** A chart was edited: the song plays the variant that was made, or is drawn again */
  chartEdited(event: ChartEditedEvent): void
}

/** A song's chart with the changes in it, as it was last drawn */
interface Drawn {
  shown: ShownChords
  key: string | undefined
  parsed: ParsedChart
}

export class ChordsController {
  #host: ChordsHost
  /**
   * Each variant's, once it was looked for, with the chart it was found in: null for one whose chords cannot be changed. (Not by the page's
   * own songs: those are made again whenever the setlist is, by a sync as well, and changes that are not saved are to stay in view)
   */
  #sessions = new Map<string, { chordpro: string; session: ChordSession | null }>()
  #drawn = new WeakMap<RuntimeSong, Drawn>()

  constructor(host: ChordsHost) {
    this.#host = host
  }

  /** (a received share has none: nothing in it can be changed) */
  get #editor(): ChordEditor | null {
    return this.#host.root.querySelector<ChordEditor>('chord-editor')
  }

  get #current(): RuntimeSong | undefined {
    return this.#host.songs[this.#host.currentSongIndex]
  }

  /** What there is of a song as it is now: undefined for one that was not looked for */
  #sessionOf(song: RuntimeSong | undefined): ChordSession | null | undefined {
    const kept = song && this.#sessions.get(song._canonicalSong.uuid)
    return kept?.chordpro === song?._canonicalSong.chordpro ? kept?.session : undefined
  }

  listen(signal: AbortSignal): void {
    const editor = this.#editor
    if (!editor) return
    editor.addEventListener(
      'chord-editor:changed',
      ({ session }) => {
        for (const [index, song] of this.#host.songs.entries())
          if (this.#sessionOf(song) === session) void this.#host.refreshSong(index)
      },
      { signal }
    )
    editor.addEventListener('chart-editor:edited', event => this.#host.chartEdited(event), {
      signal,
    })
  }

  /** The sections one of a song's chords is sung in */
  sungIn(song: RuntimeSong, at: ChordAt): string[] {
    return this.#sessionOf(song)?.sungIn(at) ?? []
  }

  /** Chords of a song were changed, in its line's editor */
  change(song: RuntimeSong, typed: TypedChord[], frame: ChordFrame): void {
    const session = this.#sessionOf(song)
    if (session) this.#editor?.change(session, typed, frame, song.currentKey as string)
  }

  /** In edit mode, find the chords of the song in view on its lead sheet, once, so that they can be pressed */
  async prepare(): Promise<void> {
    const song = this.#current
    const editor = this.#editor
    if (!isEditMode() || !song || song.missing || !editor) return
    if (this.#sessionOf(song) === undefined) {
      const { uuid, chordpro } = song._canonicalSong
      const kept = { chordpro, session: null as ChordSession | null }
      this.#sessions.set(uuid, kept)
      kept.session = await editor.start(uuid, this.#host._database())
    }
    this.follow()
    // (it may have been moved while it was looked for, or taken out)
    const index = this.#host.songs.indexOf(song)
    if (this.#sessionOf(song) && index >= 0) await this.#host.refreshSong(index)
  }

  /** Another song is in view: the bar is about that one */
  follow(): void {
    const editor = this.#editor
    if (editor) editor.session = this.#sessionOf(this.#current) ?? null
  }

  /** The lead sheet of a song with the changes in it, or the one it has */
  sheetOf(song: RuntimeSong, melody: Score): Score {
    const session = this.#sessionOf(song)
    return session?.changes.length ? session.shown.score : melody
  }

  /** A song's chart as it is shown: with the changes in it, or as it is in the setlist */
  chartOf(song: RuntimeSong): ParsedChart {
    const session = this.#sessionOf(song)
    return session?.changes.length ? this.#parsed(song, session.shown) : song.parsed
  }

  /** Have a song drawn with the changes in it, its chords there to be pressed in edit mode */
  give(content: SongContent, song: RuntimeSong): void {
    const session = this.#sessionOf(song)
    content.chords = session && isEditMode() ? session.shown : null
    content.parsed = this.chartOf(song)
  }

  #parsed(song: RuntimeSong, shown: ShownChords): ParsedChart {
    const key = song.currentKey
    const before = this.#drawn.get(song)
    if (before?.shown === shown && before.key === key) return before.parsed
    const { parsed } = songAsPlayed(
      { ...song._canonicalSong, chordpro: shown.text },
      song._setlistEntry,
      this.#host.parser
    )
    this.#drawn.set(song, { shown, key, parsed })
    return parsed
  }
}
