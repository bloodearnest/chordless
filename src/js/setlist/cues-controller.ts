/**
 * The cues on a setlist's songs (docs/CUES.md): loads the two places a song's cues are kept,
 * gives each song's display the ones to draw, and, in edit mode, opens the editor when a line, a bar, a title or
 * a cue is held and keeps what comes of it. Which cue goes where is cues/store.ts.
 */
import '../../components/cue-editor.ts'
import type { CueEditor } from '../../components/cue-editor.ts'
import { CueRequestEvent } from '../../components/song-section.ts'
import { barAnchor, lineAnchor, lineLyrics, sectionAnchor } from '../cues/anchor.ts'
import { healSources } from '../cues/heal.ts'
import { type ChartCues, cuesBySection } from '../cues/shown.ts'
import {
  allCues,
  type CueSources,
  changedSources,
  DEFAULT_CUE_KIND,
  putCue,
  removeCue,
  sharedCues,
  songNote,
  withText,
} from '../cues/store.ts'
import { isCue } from '../cues/validate.ts'
import type { ChartCue, Setlist, SharedChartCue } from '../data-types.ts'
import { reportError } from '../telemetry/telemetry.ts'
import { t } from '../text.ts'
import { toast } from '../toast.ts'
import { ulid } from '../ulid.ts'
import { errorMessage } from '../utils/errors.ts'
import type { AccessController } from './access-controller.ts'
import { loadSetlistCues, type SongRef, saveSetlistCues } from './local-state.ts'
import type { RuntimeSong } from './runtime-songs.ts'

/** What the controller asks of the page it is in */
export interface CuesHost {
  readonly root: HTMLElement
  readonly songs: RuntimeSong[]
  readonly currentSetlist: Setlist | undefined
  readonly currentSetlistId: string | null
  /** Keep these as the cues everyone with the setlist sees on the song at `index` */
  setCues(index: number, cues: SharedChartCue[]): Promise<void>
  /** Whether the user may share a cue with everyone */
  readonly access: Pick<AccessController, 'mayShare'>
  /** Have a song shown as everything is for it now, if it is drawn */
  refreshSong(index: number): Promise<void>
  /** The cues drawn have changed: the bar under the header says whether the song has one */
  cuesShown(): void
}

export class CuesController {
  #host: CuesHost
  /**
   * By song, not by its place: a song moved in the setlist takes its cues with it, and
   * an edit or a heal is written to the entry the song is in now
   */
  #sources = new Map<RuntimeSong, CueSources>()
  #editor: CueEditor | null = null
  /** Cues that cannot be read were reported, for as long as the page is open */
  #told = false

  constructor(host: CuesHost) {
    this.#host = host
  }

  #refOf(index: number): SongRef {
    const song = this.#host.songs[index]
    return { songId: song?.songId ?? '', songUuid: song?._setlistEntry.songUuid }
  }

  #songRefs(): SongRef[] {
    return this.#host.songs.map((_, index) => this.#refOf(index))
  }

  /** Read every song's cues: those in the setlist (everyone's), and those on this device for it (the user's own) */
  async load(): Promise<void> {
    const { currentSetlist: setlist, currentSetlistId: id } = this.#host
    const { songs } = this.#host
    this.#sources = new Map(
      songs.map((song, index) => [
        song,
        {
          shared: sharedCues(setlist?.songs[index], setlist?.modifiedDate),
          private: loadSetlistCues(id, this.#refOf(index)),
        },
      ])
    )
    this.#healPrivate()
    this.#tellUnreadable()
  }

  /** Something wrote a cue that cannot be read: it is not shown, which nobody would know to say, so it is reported (how many, and nothing of them) */
  #tellUnreadable() {
    const lists = [...this.#sources.values()].flatMap(({ shared, private: own }) => [shared, own])
    const count = lists.flat().filter(each => !isCue(each)).length
    if (!count || this.#told) return
    this.#told = true
    reportError(new Error(`${count} cues of a setlist cannot be read`), {
      'chordless.error.where': 'cues.unreadable',
    })
  }

  /** The sources with where their cues are kept brought up to the chart */
  #healed(song: RuntimeSong, sources: CueSources, kind: 'private' | 'shared') {
    return song.parsed ? healSources(song.parsed.sections, sources, [kind]) : null
  }

  /**
   * The chart is fixed in place and the fix arrives by sync, so where a cue is can differ from
   * where it is kept. The user's own are kept up to date as the setlist is drawn (this device only,
   * so nothing is sent); see cues/anchor.ts
   */
  #healPrivate() {
    this.#host.songs.forEach((song, index) => {
      const sources = this.#sources.get(song)
      const healed = sources && this.#healed(song, sources, 'private')
      if (!healed) return
      this.#sources.set(song, healed)
      saveSetlistCues(
        this.#host.currentSetlistId,
        this.#refOf(index),
        healed.private,
        this.#songRefs()
      )
    })
  }

  /**
   * The same for those shared with everyone, which are in the setlist and so are written by someone
   * who can write it, when they finish editing (not by every device that sees a fix: others find
   * their place the same way from what is kept, without writing)
   */
  async healShared(): Promise<void> {
    if (!(await this.#host.access.mayShare())) return
    for (const [index, song] of this.#host.songs.entries()) {
      const sources = this.#sources.get(song)
      const healed = sources && this.#healed(song, sources, 'shared')
      if (!healed) continue
      this.#sources.set(song, healed)
      try {
        await this.#host.setCues(index, healed.shared)
      } catch (error) {
        console.error('[Cues] Could not keep where cues are:', error)
        reportError(error, { 'chordless.error.where': 'cues.keep' })
      }
    }
  }

  /** The cues to draw on a song, all of them, where they are on this chart of it */
  chartCues(index: number, chart = this.#host.songs[index]?.parsed): ChartCues | null {
    const song = this.#host.songs[index]
    const sources = song && this.#sources.get(song)
    if (!chart || !sources) return null
    return cuesBySection(chart.sections, sources)
  }

  /** Whether the song at `index` has a cue on the whole of it for everyone (one is enough) */
  hasForSong(index: number): boolean {
    const song = this.#host.songs[index]
    const sources = song && this.#sources.get(song)
    return Boolean(sources && songNote(sources))
  }

  #refresh(index: number) {
    void this.#host.refreshSong(index)
    this.#host.cuesShown()
  }

  /** Listen for the editor to be asked for */
  listen(signal: AbortSignal): void {
    this.#host.root.addEventListener(
      CueRequestEvent.type,
      event => void this.#edit(event as CueRequestEvent),
      { signal }
    )
  }

  async #edit(event: CueRequestEvent) {
    const { songIndex: index } = event
    const song = this.#host.songs[index]
    const sources = song && this.#sources.get(song)
    if (!song || !sources) return

    // (the bar's button names none: a song has one for everyone, so where there is one, that is what is changed)
    const existing = event.cueId
      ? allCues(sources).find(({ cue }) => cue.id === event.cueId)
      : event.spot.place === 'song'
        ? songNote(sources)
        : undefined
    const cue: ChartCue = existing?.cue ?? {
      id: ulid(),
      anchor: this.#anchorFor(event, song),
      body: { kind: 'text', text: '' },
      modified: new Date().toISOString(),
    }
    // (a drawing is not edited as text)
    if (cue.body.kind !== 'text') return

    // (one on the whole song is the leader's, for everyone. Someone's own from before that was so stays theirs, until they say otherwise)
    const isSongNote = existing ? cue.anchor.kind === 'song' : event.spot.place === 'song'
    const canShare = await this.#host.access.mayShare()
    const everyoneOnly = canShare && isSongNote && (!existing || existing.kind === 'shared')

    this.#editor ??= this.#host.root.appendChild(document.createElement('cue-editor'))
    const result = await this.#editor.edit({
      anchorElement: event.element,
      about: this.#about(event, song),
      text: cue.body.text,
      kind: everyoneOnly ? 'shared' : (existing?.kind ?? DEFAULT_CUE_KIND),
      canShare,
      everyoneOnly,
      isSongNote,
      isNew: !existing,
    })
    if (!result) return

    if (result.action === 'delete' || !result.text) {
      if (existing) await this.#apply(song, removeCue(sources, cue.id), isSongNote, sources)
      return
    }
    // (it was left as it is)
    if (existing && result.text === cue.body.text && result.kind === existing.kind) return
    const next = putCue(sources, withText(cue, result.text), result.kind)
    await this.#apply(song, next, isSongNote)
  }

  #anchorFor(
    { spot, sectionIndex: index }: CueRequestEvent,
    song: RuntimeSong
  ): ChartCue['anchor'] {
    const { sections } = song.parsed
    if (spot.place === 'song' || !sections[index]) return { kind: 'song' }
    if (spot.place === 'line') return lineAnchor(sections, index, spot.line)
    if (spot.place === 'bar') return barAnchor(sections, index, spot.bar)
    return sectionAnchor(sections, index)
  }

  /** What the cue is on, for the editor's heading: “Amazing grace”, a bar of Intro, Chorus (a note on the whole song has a heading of its own) */
  #about({ spot, sectionIndex }: CueRequestEvent, song: RuntimeSong): string {
    const section = song.parsed.sections[sectionIndex]
    if (spot.place === 'song') return ''
    const label = section?.label
    if (spot.place === 'bar')
      return label ? t('cue-about-bar-of', { section: label }) : t('cue-about-bar')
    if (spot.place === 'title')
      return label ? t('cue-about-quoted', { text: label }) : t('cue-about-section')
    const text = section ? lineLyrics(section, spot.line).replace(/\s+/g, ' ').trim() : ''
    return text ? t('cue-about-quoted', { text }) : t('cue-about-line')
  }

  /** Keep what changed (only the places that differ), show it, and for a deletion (`before`: what was there) offer Undo */
  async #apply(song: RuntimeSong, next: CueSources, isSongNote: boolean, before?: CueSources) {
    // (where the song is now: an Undo can come after it has been moved; none once the setlist is drawn again)
    const index = this.#host.songs.indexOf(song)
    const previous = this.#sources.get(song)
    if (index < 0 || !previous) return
    const changed = changedSources(previous, next)
    this.#sources.set(song, next)
    this.#refresh(index)
    try {
      if (changed.includes('private')) {
        saveSetlistCues(
          this.#host.currentSetlistId,
          this.#refOf(index),
          next.private,
          this.#songRefs()
        )
      }
      if (changed.includes('shared')) await this.#host.setCues(index, next.shared)
    } catch (error) {
      this.#sources.set(song, previous)
      this.#refresh(index)
      toast(t(isSongNote ? 'toast-song-note-save-failed' : 'toast-cue-save-failed'), {
        kind: 'error',
        details: errorMessage(error),
      })
      return
    }
    if (before) {
      toast(t(isSongNote ? 'toast-song-note-deleted' : 'toast-cue-deleted'), {
        action: { label: t('action-undo'), run: () => void this.#apply(song, before, isSongNote) },
      })
    }
  }
}
