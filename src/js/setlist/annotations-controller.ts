/**
 * The annotations on a setlist's songs (docs/ANNOTATIONS.md): loads the two places a song's annotations are kept,
 * gives each song's display the ones to draw, and, in edit mode, opens the editor when a line, a bar, a title or
 * an annotation is held and keeps what comes of it. Which annotation goes where is annotations/store.ts.
 */
import '../../components/annotation-editor.ts'
import type { AnnotationEditor } from '../../components/annotation-editor.ts'
import { AnnotationRequestEvent } from '../../components/song-section.ts'
import { barAnchor, lineAnchor, lineLyrics, sectionAnchor } from '../annotations/anchor.ts'
import { healSources } from '../annotations/heal.ts'
import { annotationsBySection, type ChartAnnotations } from '../annotations/shown.ts'
import {
  type AnnotationSources,
  allAnnotations,
  changedSources,
  DEFAULT_ANNOTATION_KIND,
  hasSongAnnotation,
  putAnnotation,
  removeAnnotation,
  sharedAnnotations,
} from '../annotations/store.ts'
import { isAnnotation } from '../annotations/validate.ts'
import type { ChartAnnotation, ParsedChart, Setlist, SharedChartAnnotation } from '../data-types.ts'
import { reportError } from '../telemetry/telemetry.ts'
import { t } from '../text.ts'
import { toast } from '../toast.ts'
import { ulid } from '../ulid.ts'
import { errorMessage } from '../utils/errors.ts'
import type { AccessController } from './access-controller.ts'
import type { ChordsController } from './chords-controller.ts'
import { loadSetlistAnnotations, type SongRef, saveSetlistAnnotations } from './local-state.ts'
import type { RuntimeSong } from './runtime-songs.ts'

/** What the controller asks of the page it is in */
export interface AnnotationsHost {
  readonly root: HTMLElement
  readonly songs: RuntimeSong[]
  readonly currentSetlist: Setlist | undefined
  readonly currentSetlistId: string | null
  /** A song's chart as it is shown: with chords in it that were changed and are not saved, if there are any */
  chartShown(song: RuntimeSong): ParsedChart
  /** Keep these as the annotations everyone with the setlist sees on the song at `index` */
  setAnnotations(index: number, annotations: SharedChartAnnotation[]): Promise<void>
  /** Whether the user may change the setlist for everyone, its shared annotations too, and share one with everyone */
  readonly access: Pick<AccessController, 'mayControl' | 'mayShare'>
  /** Have a song shown as everything is for it now, if it is drawn */
  refreshSong(index: number): Promise<void>
  /** The songs' chords, which are changed in the same editor as a line's annotation */
  readonly chords: Pick<ChordsController, 'sungIn' | 'change'>
  /** The annotations drawn have changed: the bar under the header says whether the song has one */
  annotationsShown(): void
}

export class AnnotationsController {
  #host: AnnotationsHost
  /**
   * By song, not by its place: a song moved in the setlist takes its annotations with it, and
   * an edit or a heal is written to the entry the song is in now
   */
  #sources = new Map<RuntimeSong, AnnotationSources>()
  #editor: AnnotationEditor | null = null
  /** Annotations that cannot be read were reported, for as long as the page is open */
  #told = false

  constructor(host: AnnotationsHost) {
    this.#host = host
  }

  #refOf(index: number): SongRef {
    const song = this.#host.songs[index]
    return { songId: song?.songId ?? '', songUuid: song?._setlistEntry.songUuid }
  }

  #songRefs(): SongRef[] {
    return this.#host.songs.map((_, index) => this.#refOf(index))
  }

  /** Read every song's annotations: those in the setlist (everyone's), and those on this device for it (the user's own) */
  async load(): Promise<void> {
    const { currentSetlist: setlist, currentSetlistId: id } = this.#host
    const { songs } = this.#host
    this.#sources = new Map(
      songs.map((song, index) => [
        song,
        {
          shared: sharedAnnotations(setlist?.songs[index], setlist?.modifiedDate),
          private: loadSetlistAnnotations(id, this.#refOf(index)),
        },
      ])
    )
    this.#healPrivate()
    this.#tellUnreadable()
  }

  /** Something wrote an annotation that cannot be read: it is not shown, which nobody would know to say, so it is reported (how many, and nothing of them) */
  #tellUnreadable() {
    const lists = [...this.#sources.values()].flatMap(({ shared, private: own }) => [shared, own])
    const count = lists.flat().filter(each => !isAnnotation(each)).length
    if (!count || this.#told) return
    this.#told = true
    reportError(new Error(`${count} annotations of a setlist cannot be read`), {
      'chordless.error.where': 'annotations.unreadable',
    })
  }

  /** The sources with where their annotations are kept brought up to the chart */
  #healed(song: RuntimeSong, sources: AnnotationSources, kind: 'private' | 'shared') {
    return song.parsed ? healSources(song.parsed.sections, sources, [kind]) : null
  }

  /**
   * The chart is fixed in place and the fix arrives by sync, so where an annotation is can differ from
   * where it is kept. The user's own are kept up to date as the setlist is drawn (this device only,
   * so nothing is sent); see annotations/anchor.ts
   */
  #healPrivate() {
    this.#host.songs.forEach((song, index) => {
      const sources = this.#sources.get(song)
      const healed = sources && this.#healed(song, sources, 'private')
      if (!healed) return
      this.#sources.set(song, healed)
      saveSetlistAnnotations(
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
        await this.#host.setAnnotations(index, healed.shared)
      } catch (error) {
        console.error('[Annotations] Could not keep where annotations are:', error)
        reportError(error, { 'chordless.error.where': 'annotations.keep' })
      }
    }
  }

  /** The annotations to draw on a song, all of them, where they are on this chart of it */
  chartAnnotations(
    index: number,
    chart = this.#host.songs[index]?.parsed
  ): ChartAnnotations | null {
    const song = this.#host.songs[index]
    const sources = song && this.#sources.get(song)
    if (!chart || !sources) return null
    return annotationsBySection(chart.sections, sources)
  }

  /** Whether the song at `index` has an annotation on the whole of it that the user can change (one is enough) */
  hasForSong(index: number): boolean {
    const song = this.#host.songs[index]
    const sources = song && this.#sources.get(song)
    return Boolean(sources && hasSongAnnotation(sources, this.#host.access.mayControl))
  }

  #refresh(index: number) {
    void this.#host.refreshSong(index)
    this.#host.annotationsShown()
  }

  /** Listen for the editor to be asked for */
  listen(signal: AbortSignal): void {
    this.#host.root.addEventListener(
      AnnotationRequestEvent.type,
      event => void this.#edit(event as AnnotationRequestEvent),
      { signal }
    )
  }

  /** Edit mode was left: the chords are folded away in the editor when it is next opened */
  foldChords(): void {
    if (this.#editor) this.#editor.chordsOpen = false
  }

  async #edit(event: AnnotationRequestEvent) {
    const { songIndex: index, chords } = event
    const song = this.#host.songs[index]
    const sources = song && this.#sources.get(song)
    if (!song || !sources) return

    const existing = event.annotationId
      ? allAnnotations(sources).find(({ annotation }) => annotation.id === event.annotationId)
      : undefined
    const annotation: ChartAnnotation = existing?.annotation ?? {
      id: ulid(),
      anchor: this.#anchorFor(event, song),
      body: { kind: 'text', text: '' },
      modified: new Date().toISOString(),
    }
    // (a drawing is not edited as text)
    if (annotation.body.kind !== 'text') return

    this.#editor ??= this.#host.root.appendChild(document.createElement('annotation-editor'))
    const result = await this.#editor.edit({
      anchorElement: event.element,
      about: this.#about(event, song),
      text: annotation.body.text,
      kind: existing?.kind ?? DEFAULT_ANNOTATION_KIND,
      canShare: await this.#host.access.mayShare(),
      isNew: !existing,
      chords,
      sungIn: at => this.#host.chords.sungIn(song, at),
    })
    if (!result) return
    if (chords) this.#host.chords.change(song, result.changes, chords.frame)

    if (result.action === 'delete' || !result.text) {
      if (existing)
        await this.#apply(
          song,
          removeAnnotation(sources, annotation.id),
          t('toast-annotation-deleted'),
          sources
        )
      return
    }
    // (only its chords were changed)
    if (existing && result.text === annotation.body.text && result.kind === existing.kind) return
    const next = putAnnotation(
      sources,
      { ...annotation, body: { kind: 'text', text: result.text } },
      result.kind
    )
    await this.#apply(song, next)
  }

  #anchorFor(
    { spot, sectionIndex: index }: AnnotationRequestEvent,
    song: RuntimeSong
  ): ChartAnnotation['anchor'] {
    const { sections } = this.#host.chartShown(song)
    if (spot.place === 'song' || !sections[index]) return { kind: 'song' }
    if (spot.place === 'line') return lineAnchor(sections, index, spot.line)
    if (spot.place === 'bar') return barAnchor(sections, index, spot.bar)
    return sectionAnchor(sections, index)
  }

  /** What the annotation is on, for the editor's heading: “Amazing grace”, a bar of Intro, Chorus, the song */
  #about({ spot, sectionIndex }: AnnotationRequestEvent, song: RuntimeSong): string {
    const section = this.#host.chartShown(song).sections[sectionIndex]
    if (spot.place === 'song') return t('annotation-about-song')
    const label = section?.label
    if (spot.place === 'bar')
      return label ? t('annotation-about-bar-of', { section: label }) : t('annotation-about-bar')
    if (spot.place === 'title')
      return label ? t('annotation-about-quoted', { text: label }) : t('annotation-about-section')
    const text = section ? lineLyrics(section, spot.line).replace(/\s+/g, ' ').trim() : ''
    return text ? t('annotation-about-quoted', { text }) : t('annotation-about-line')
  }

  /** Keep what changed (only the places that differ), show it, and for a deletion offer Undo */
  async #apply(
    song: RuntimeSong,
    next: AnnotationSources,
    deleted?: string,
    before?: AnnotationSources
  ) {
    // (where the song is now: an Undo can come after it has been moved; none once the setlist is drawn again)
    const index = this.#host.songs.indexOf(song)
    const previous = this.#sources.get(song)
    if (index < 0 || !previous) return
    const changed = changedSources(previous, next)
    this.#sources.set(song, next)
    this.#refresh(index)
    try {
      if (changed.includes('private')) {
        saveSetlistAnnotations(
          this.#host.currentSetlistId,
          this.#refOf(index),
          next.private,
          this.#songRefs()
        )
      }
      if (changed.includes('shared')) await this.#host.setAnnotations(index, next.shared)
    } catch (error) {
      this.#sources.set(song, previous)
      this.#refresh(index)
      toast(t('toast-annotation-save-failed'), {
        kind: 'error',
        details: errorMessage(error),
      })
      return
    }
    if (deleted && before) {
      toast(deleted, {
        action: { label: t('action-undo'), run: () => void this.#apply(song, before) },
      })
    }
  }
}
