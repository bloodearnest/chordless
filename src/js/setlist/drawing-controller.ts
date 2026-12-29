/**
 * Which songs have their chart in the page (docs/LAZY_SONGS.md): the one in view, drawn before it is seen, and those near it, one a frame;
 * the ones far from it are taken away. How far is near is tuned to the device, and none of it is done while the page is being scrolled.
 * What a song is shown with is the page's to say (`giveSong`): this is only when.
 */
import type { SongContent } from '../../components/song-content.ts'
import { songSelectLink } from '../library/songselect-link.ts'
import {
  getLearnedWindowLevel,
  getScrollToTopOnSwipe,
  getWindowSetting,
  setLearnedWindowLevel,
} from '../settings/preferences.ts'
import { t } from '../text.ts'
import type { RuntimeSong } from './runtime-songs.ts'
import {
  NEAR_RADIUS,
  SCROLL_SETTLE_MS,
  SHEET_KEEP_EXTRA,
  songsToDraw,
  songsToDrop,
} from './song-window.ts'
import { type WindowLevel, WindowTuner, windowLevel } from './window-tuner.ts'

/** What the controller asks of the page it is in */
export interface DrawingHost {
  readonly root: HTMLElement
  readonly songs: RuntimeSong[]
  /** The songs shown as their lead sheet, by place */
  readonly _melodyOn: ReadonlySet<number>
  /** The page has been left */
  readonly _disposed: boolean
  /** Give a song everything it is shown with, as the page has it now */
  giveSong(content: SongContent, song: RuntimeSong, index: number): void
  /** Look for a song's lead sheet, and have the song shown as what its mode says */
  applyMelodyMode(index: number): Promise<void>
}

export class DrawingController {
  #host: DrawingHost
  /** Songs to draw next, nearest to the one in view first, one a frame */
  queue: number[] = []
  /** Songs to take away after them, the furthest first, one a frame */
  #dropQueue: number[] = []
  #frame = 0
  #wait?: ReturnType<typeof setTimeout>
  /** Until when the page is taken to be scrolling: songs are not drawn or taken away while it is */
  #scrollingUntil = 0
  /** When the last of a run of frames that drew songs was, to tell a long one: unset when the run stops */
  #lastFrame: number | undefined = undefined
  /** How far from the one in view a song is kept, where something sets it (the tests): else the window's level says */
  keepRadius: number | undefined = undefined
  /** Tunes how far ahead songs are drawn to what this device can do (`getWindowSetting`: unless pinned) */
  readonly tuner = new WindowTuner(getLearnedWindowLevel(), setLearnedWindowLevel)
  /** How many songs were drawn when the setlist was first shown, for the report of it opening */
  drawnAtOpen = 0
  /** How far a song that is not drawn was scrolled, to put back when it is (by its section's id) */
  readonly keptScrolls = new Map<string, number>()

  constructor(host: DrawingHost) {
    this.#host = host
  }

  /** What is drawn or taken away waits for the page to stop scrolling (capture, as scroll does not bubble) */
  listen(signal: AbortSignal): void {
    window.addEventListener('scroll', () => this.#scrolling(), {
      signal,
      capture: true,
      passive: true,
    })
  }

  /** The page is left: nothing more is drawn or taken away */
  stop(): void {
    cancelAnimationFrame(this.#frame)
    clearTimeout(this.#wait)
    this.queue = []
    this.#dropQueue = []
  }

  /** A song that is drawn, in its place in the row; null for one that is not */
  contentOf(index: number): SongContent | null {
    return this.#host.root.querySelector<SongContent>(`#song-${index} song-content`)
  }

  /** Whether a song has its chart in the page yet */
  isDrawn(index: number): boolean {
    return this.contentOf(index) !== null
  }

  /** How many songs are drawn now */
  count(): number {
    return this.#host.root.querySelectorAll('song-content').length
  }

  /** How far ahead songs are drawn and kept now: pinned in Preferences, or what the tuning has settled on */
  window(): WindowLevel {
    return windowLevel(getWindowSetting(), this.tuner.level)
  }

  /** The same, for the report of the setlist opening: `auto:2`, `pinned:1` */
  windowReport(): string {
    const setting = getWindowSetting()
    return setting === 'auto' ? `auto:${this.tuner.level}` : `pinned:${setting}`
  }

  /** The setlist is shown, at song `index` (-1: the overview): that one is drawn now, before it is scrolled to, and the ones near it follow */
  open(index: number): void {
    this.drawnAtOpen = songsToDraw(index, this.#host.songs.length, this.window().ahead).length
    void this.around(index)
  }

  /** The songs have changed places, with song `index` in view: where they were scrolled to is by place, and the near ones are others now */
  moved(index: number): void {
    this.keptScrolls.clear()
    void this.around(index)
  }

  /**
   * Have the songs near song `index` (-1: the overview) drawn: that one at once, if it is not, as
   * it is about to be seen, and the ones it will swipe to one to a frame after it, nearest first,
   * so that no frame has to draw more than a song; and the ones far from it taken away, the furthest
   * first, one a frame after those (`keepRadius`: more than are drawn ahead, so that going back and
   * forth does not draw a song again and again; one shown as its lead sheet is kept `SHEET_KEEP_EXTRA`
   * further, as it is engraved again at a cost). What the last call left to do is dropped: the person has gone somewhere else.
   * None of it while the page is being scrolled (`#scrolling`).
   */
  around(index: number): Promise<void> {
    const { songs, _disposed, _melodyOn } = this.#host
    // (a page that has been left draws nothing: its elements are gone, or going)
    if (_disposed) return Promise.resolve()
    this.#showNear(index)
    const todo = songsToDraw(index, songs.length, this.window().ahead).filter(
      wanted => !this.isDrawn(wanted)
    )
    const urgent = todo[0] === index ? todo.shift() : undefined
    const drawn = songs.map((_, place) => place).filter(place => this.isDrawn(place))
    this.queue = todo
    const keep = this.keepRadius ?? this.window().keep
    // (a song shown as its lead sheet is kept further out: it is engraved again when it is drawn again)
    this.#dropQueue = songsToDrop(drawn, index, keep).filter(
      place => !_melodyOn.has(place) || Math.abs(place - index) > keep + SHEET_KEEP_EXTRA
    )
    // Give the overview its first paint before drawing neighbours. A move or disposal
    // cancels this frame just like any other queued draw.
    if (index === -1) {
      cancelAnimationFrame(this.#frame)
      clearTimeout(this.#wait)
      this.#frame = requestAnimationFrame(() => this.#next())
    } else this.#next()
    return urgent === undefined ? Promise.resolve() : this.draw(urgent)
  }

  /**
   * Put a song's chart in its place in the row. The chart is in the page when this returns its
   * promise (what has to wait for the chart to be drawn waits for that), and the song is drawn the
   * same way as one drawn again after an edit: with the section states, and as its lead sheet
   * if it is shown as one. Nothing if it is already drawn, or has no chart.
   */
  async draw(index: number): Promise<void> {
    const song = this.#host.songs[index]
    const section = this.#host.root.querySelector<HTMLElement>(`#song-${index}`)
    const place = section?.querySelector<HTMLElement>('.song-place')
    if (!song?.parsed || !section || !place || this.isDrawn(index)) return
    console.timeStamp(`draw ${index + 1}`)
    const content = document.createElement('song-content')
    this.#host.giveSong(content, song, index)
    place.appendChild(content)
    if (song.missing) {
      // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
      const note = document.createElement('p')
      note.textContent = t('space-data-missing-song')
      // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
      const link = document.createElement('a')
      link.href = songSelectLink({ title: song.title, ccli: song.ccliNumber ?? null })
      link.target = '_blank'
      link.rel = 'noopener'
      link.textContent = t('space-data-get-song')
      place.append(note, link)
    }
    await content.updateComplete
    if (this.#host._disposed) return
    const top = this.keptScrolls.get(section.id)
    if (top !== undefined) {
      this.keptScrolls.delete(section.id)
      section.scrollTop = top
    }
    // (its bars are its lead sheet's, however it comes to be seen: it is swiped to as often as it is opened)
    await this.#host.applyMelodyMode(index)
  }

  /**
   * Take a song's chart out of the page, keeping its place in the row. Where it was scrolled to is kept,
   * to put back if it is drawn again, unless songs start at their top. (A song drawn without limit
   * was slow to scroll, and slower to the end of a long setlist.)
   */
  takeAway(index: number): void {
    const section = this.#host.root.querySelector<HTMLElement>(`#song-${index}`)
    const place = section?.querySelector<HTMLElement>('.song-place')
    if (!section || !place || !this.isDrawn(index)) return
    if (section.scrollTop > 0 && !getScrollToTopOnSwipe()) {
      this.keptScrolls.set(section.id, section.scrollTop)
    }
    console.timeStamp(`drop ${index + 1}`)
    place.replaceChildren()
  }

  /** Draw a song that has another text now, from its top */
  async drawAnew(index: number): Promise<void> {
    this.takeAway(index)
    this.keptScrolls.delete(`song-${index}`)
    await this.draw(index)
  }

  /**
   * Mark the songs next to song `index` (-1: the overview) as the ones that are painted (`data-near`), the
   * others being hidden where the browser cannot skip them itself (`data-hide-far` on the row, `style.css`):
   * a song that is drawn and off the screen is otherwise composited and painted, which is what iOS 17
   * spends its time on as the later songs of a long setlist are swiped to. Done at once, before the
   * scroll, so the song being swiped to is never hidden.
   */
  #showNear(index: number): void {
    const { root, songs } = this.#host
    const near = new Set(songsToDraw(index, songs.length, NEAR_RADIUS))
    for (const [place] of songs.entries()) {
      root
        .querySelector<HTMLElement>(`#song-${place}`)
        ?.toggleAttribute('data-near', near.has(place))
    }
  }

  /** One thing from the queues a frame, once the page has stopped scrolling: the draws first, then the drops */
  #next(): void {
    cancelAnimationFrame(this.#frame)
    clearTimeout(this.#wait)
    if (this.queue.length === 0 && this.#dropQueue.length === 0) {
      this.#lastFrame = undefined
      return
    }
    // (a page that is moving is not changed: a swipe that is settling, or text that is being scrolled
    // to read, is not made to stutter by a song being made in it)
    const wait = this.#scrollingUntil - performance.now()
    if (wait > 0) {
      this.#lastFrame = undefined
      this.#wait = setTimeout(() => this.#next(), wait)
      return
    }
    // (stop() cancels the frame and the wait, and around() does not ask for one after it)
    this.#frame = requestAnimationFrame(now => {
      // (frames that come one after the other as songs are drawn: a long gap is the song just drawn being dear)
      if (this.#lastFrame !== undefined && !document.hidden && getWindowSetting() === 'auto') {
        this.tuner.observe(now - this.#lastFrame)
      }
      this.#lastFrame = now
      const next = this.queue.shift()
      if (next !== undefined) void this.draw(next)
      else {
        const away = this.#dropQueue.shift()
        if (away !== undefined) this.takeAway(away)
      }
      this.#next()
    })
  }

  /** Something in the page scrolled: what is to be drawn or taken away waits until it has stopped for a moment */
  #scrolling(): void {
    this.#scrollingUntil = performance.now() + SCROLL_SETTLE_MS
    if (this.queue.length > 0 || this.#dropQueue.length > 0) this.#next()
  }
}
