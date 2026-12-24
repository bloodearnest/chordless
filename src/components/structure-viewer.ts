import { css, html, LitElement, nothing } from 'lit'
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
 * the song scrolls, and takes no room of its own: it is over the chart, with a background that lets a chord under it be read (and no
 * blur, which would hide it). On a phone it is closed to a button, which folds the list out under it.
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
    _open: { state: true },
  }

  declare songIndex: number
  declare entries: ViewerEntry[]
  declare _open: boolean

  #outside: AbortController | null = null

  static override styles = css`
    :host {
      /* (no height, so that the song starts where it would without it) */
      display: block;
      position: sticky;
      top: 0;
      height: 0;
      z-index: 2;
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

    /* (open for a moment, over the words of a narrow screen: less is seen through it, so that it can be read) */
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
      /* (clear of the header above and the media player below: a long one scrolls) */
      max-height: calc(100dvh - var(--header-height, 4rem) - 9rem);
      overflow-y: auto;
      scrollbar-width: none;
    }

    .opened ol {
      display: block;
    }

    /* (every target is 44px, as they are tapped while playing: the text is small, not what is touched) */
    li button {
      width: 100%;
      min-width: 2.75rem;
      min-height: 2.75rem;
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

      ol {
        display: block;
      }
    }
  `

  constructor() {
    super()
    this.songIndex = 0
    this.entries = []
    this._open = false
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#show(false)
  }

  /** Open the list, or close it (on a phone). While it is open a touch anywhere else closes it */
  #show(open: boolean): void {
    this._open = open
    this.#outside?.abort()
    this.#outside = null
    if (!open) return
    this.#outside = new AbortController()
    const { signal } = this.#outside
    document.addEventListener(
      'pointerdown',
      event => {
        if (!event.composedPath().includes(this)) this.#show(false)
      },
      { signal, passive: true }
    )
  }

  /** Escape closes the list, and does no more */
  #onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !this._open) return
    event.preventDefault()
    event.stopPropagation()
    this.#show(false)
  }

  #jump(index: number): void {
    this.#show(false)
    this.dispatchEvent(new StructureJumpEvent(this.songIndex, index))
  }

  override render() {
    if (!this.entries.length) return nothing
    return html`<nav class=${this._open ? 'opened' : ''} aria-label=${t('song-structure')} @keydown=${this.#onKeydown}>
      <button
        class="open"
        type="button"
        aria-label=${t('song-structure')}
        aria-expanded=${this._open}
        @click=${() => this.#show(!this._open)}
      >
        <app-icon name="structure" size="20"></app-icon>
        <app-icon name=${this._open ? 'chevron-up' : 'chevron-down'} size="16"></app-icon>
      </button>
      <ol>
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
