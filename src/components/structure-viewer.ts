import { css, html, LitElement, nothing, type PropertyValues } from 'lit'
import { classMap } from 'lit/directives/class-map.js'
import { getStructureOpen, StructureOpenEvent, setStructureOpen } from '../js/preferences.ts'
import { codeWithTimes, type ViewerEntry } from '../js/structure-viewer.ts'
import { t } from '../js/text.ts'
import './icon.ts'

/** A section of the structure was tapped: go to it (its index in the song's chart) */
export class StructureJumpEvent extends Event {
  static readonly type = 'structure-viewer:jump'
  readonly songIndex: number
  readonly sectionIndex: number
  constructor(songIndex: number, sectionIndex: number) {
    super(StructureJumpEvent.type, { bubbles: true, composed: true })
    this.songIndex = songIndex
    this.sectionIndex = sectionIndex
  }
}

/**
 * The order a song's sections are sung in, at the top right of the song (docs/RECONCILE.md, "The structure viewer"). It stays there as
 * the song scrolls (on a phone it goes and comes back with the header: `header-autohide.ts`), and takes no room of its own: it is over the chart, with a background that lets a chord under it be read (and no
 * blur, which would hide it). On a phone it is closed to a button, which folds the list out under it, and it is then open, in every song,
 * until that button closes it. A list too long for the screen scrolls by itself, and fades where there is more of it.
 *
 * It goes in the song's own scroller, before the song, so that a swipe or a scroll that starts on it is the song's as anywhere else.
 *
 * @element structure-viewer
 * @fires StructureJumpEvent - A section was tapped
 */
export class StructureViewer extends LitElement {
  static override properties = {
    /** The song's place in the setlist, given back with what is tapped */
    songIndex: { type: Number, attribute: false },
    /** The sections in the order sung; none shows nothing */
    entries: { attribute: false },
    /** On a phone, it is slid right off the screen (by a transform the page sets), as the header is */
    tucked: { type: Boolean, reflect: true },
    _open: { state: true },
    _above: { state: true },
    _below: { state: true },
  }

  declare songIndex: number
  declare entries: ViewerEntry[]
  declare tucked: boolean
  declare _open: boolean
  /** There is more of the list above what is seen of it, and below */
  declare _above: boolean
  declare _below: boolean

  #resizes: ResizeObserver | null = null

  static override styles = css`
    :host {
      /* (no height, so that the song starts where it would without it) */
      display: block;
      position: sticky;
      top: 0;
      height: 0;
      z-index: 2;
    }

    :host([tucked]) {
      visibility: hidden;
    }

    /* A tab on the edge of the screen: over the song's margin first, and as little of the song as can be. Small, light and grey: the words
       and chords are what is read, and this only when it is looked for */
    nav {
      position: absolute;
      top: 0.25rem;
      right: calc(-1 * var(--song-margin, 0px));
      color: var(--text-secondary);
      font-size: 0.875rem;
      background: color-mix(in srgb, var(--bg-secondary) 60%, transparent);
      border: 1px solid var(--tint-border);
      border-right: none;
      border-radius: 8px 0 0 8px;
    }

    /* (over the words of a narrow screen: less is seen through it, so that it can be read) */
    nav.opened {
      background: color-mix(in srgb, var(--bg-secondary) 95%, transparent);
    }

    button {
      font: inherit;
      color: inherit;
      background: none;
      border: none;
      cursor: pointer;
      touch-action: manipulation;
    }

    /* The top of the tab, on a phone: the list folds out under it, as its arrow says */
    .open {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      position: relative;
      width: 100%;
      min-width: 2.25rem;
      min-height: 2.75rem;
      padding: 0;
    }

    /* (closed, it is narrower than a finger, to be off the words: it can be touched a little beside it too) */
    .open::after {
      content: '';
      position: absolute;
      inset: 0 0 0 -0.5rem;
    }

    .opened .open {
      border-bottom: 1px solid var(--tint-border);
    }

    ol {
      display: none;
      list-style: none;
      margin: 0;
      padding: 0.25rem 0;
      box-sizing: border-box;
      /* (clear of the header and its button above, and the media player below: a long one scrolls) */
      max-height: calc(100dvh - var(--header-height, 4rem) - 9rem);
      overflow-y: auto;
      scrollbar-width: none;
      --fade: 1.5rem;
    }

    /* More of it than there is room for: it fades at an end that has more, and the song does not scroll on from it */
    .above,
    .below {
      overscroll-behavior-y: contain;
      mask-image: linear-gradient(
        transparent,
        black var(--fade-above, 0px) calc(100% - var(--fade-below, 0px)),
        transparent
      );
    }

    .above {
      --fade-above: var(--fade);
    }

    .below {
      --fade-below: var(--fade);
    }

    .opened ol {
      display: block;
    }

    /* (close together, so that a long order is seen whole and covers less of the song. It is less exact to touch, but one section off is
       near the place) */
    li button {
      width: 100%;
      min-width: 2.75rem;
      min-height: 1.5rem;
      padding: 0 0.5rem;
      text-align: left;
      white-space: nowrap;
    }

    /* (one the song has no section to go to for: only read, and it cannot be tapped) */
    button:disabled {
      cursor: default;
    }

    button:focus-visible {
      outline: 2px solid var(--button-bg);
      outline-offset: -2px;
    }

    @media (hover: hover) {
      button:enabled:hover {
        background: var(--tint);
      }
    }

    /* A tablet or desktop: there is room for the list itself */
    @media (min-width: 48rem) {
      .open {
        display: none;
      }

      /* (with no button over it, it has that room too: a phone on its side is this wide, and not tall) */
      ol {
        display: block;
        max-height: calc(100dvh - var(--header-height, 4rem) - 6.5rem);
      }
    }
  `

  constructor() {
    super()
    this.songIndex = 0
    this.entries = []
    this.tucked = false
    this._open = getStructureOpen()
    this._above = false
    this._below = false
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this._open = getStructureOpen()
    window.addEventListener(StructureOpenEvent.type, this.#onOpen)
    this.#watchList()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    window.removeEventListener(StructureOpenEvent.type, this.#onOpen)
    this.#resizes?.disconnect()
  }

  /** How far down it goes from the top of its place, in px */
  get reach(): number {
    const nav = this.renderRoot.querySelector('nav')
    return nav ? nav.offsetTop + nav.offsetHeight : 0
  }

  /** It was opened or closed, here or in another song */
  #onOpen = (event: StructureOpenEvent) => {
    this._open = event.open
  }

  /** Look again at what fits when the list's size changes: it is opened, or the screen is turned */
  #watchList(): void {
    const list = this.renderRoot.querySelector('ol')
    this.#resizes?.disconnect()
    if (!list) return
    this.#resizes = new ResizeObserver(() => this.#look(list))
    this.#resizes.observe(list)
  }

  /** See whether there is more of the list above or below (a pixel is let off: a scroll can end a part of one short) */
  #look(list: HTMLElement): void {
    this._above = list.scrollTop > 1
    this._below = list.scrollHeight - list.clientHeight - list.scrollTop > 1
  }

  override updated(changed: PropertyValues): void {
    if (changed.has('entries')) this.#watchList()
  }

  #jump(index: number): void {
    this.dispatchEvent(new StructureJumpEvent(this.songIndex, index))
  }

  override render() {
    if (!this.entries.length) return nothing
    return html`<nav class=${this._open ? 'opened' : ''} aria-label=${t('song-structure')}>
      <button
        class="open"
        type="button"
        aria-label=${t('song-structure')}
        aria-expanded=${this._open}
        @click=${() => setStructureOpen(!this._open)}
      >
        <app-icon name="structure" size="20"></app-icon>
        <app-icon name=${this._open ? 'chevron-up' : 'chevron-down'} size="16"></app-icon>
      </button>
      <ol class=${classMap({ above: this._above, below: this._below })} @scroll=${(event: Event) => this.#look(event.currentTarget as HTMLElement)}>
        ${this.entries.map(entry => {
          const { name, times, index } = entry
          return html`<li><button
            type="button"
            ?disabled=${index === null}
            aria-label=${times > 1 ? t('structure-times-label', { section: name, times }) : name}
            @click=${() => this.#jump(index as number)}
          >${codeWithTimes(entry)}</button></li>`
        })}
      </ol>
    </nav>`
  }
}

customElements.define('structure-viewer', StructureViewer)

declare global {
  interface HTMLElementTagNameMap {
    'structure-viewer': StructureViewer
  }
  interface GlobalEventHandlersEventMap {
    [StructureJumpEvent.type]: StructureJumpEvent
  }
}
