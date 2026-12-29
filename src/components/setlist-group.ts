import { css, html, LitElement } from 'lit'
import { styleMap } from 'lit/directives/style-map.js'
import { SETLIST_TYPES } from '../js/setlist/new-setlist.ts'
import { readableOn } from '../js/spaces/colour.ts'
import type { SetlistSync } from '../js/sync/setlist-sync.ts'
import './setlist-sync-mark.ts'

/** A setlist as the home page lists it */
export interface SetlistRow {
  id: string
  name?: string
  displayName?: string
  /** Who leads it, if known */
  leader?: string
  /** The date it is for (`YYYY-MM-DD`), when it has one */
  date?: string
  /** The place it is in (a team, the Personal space, or Shared), named when the device has more than one */
  space?: string
  /** The colour of that place's tag */
  spaceColour?: string
  /** The kind of service, if it is not the catch-all "Other" */
  type?: string
  url?: string
  songCount?: number
  songs?: unknown[]
  /** What was changed in it here and is not on the server, if there is any */
  sync?: SetlistSync | null
}

/**
 * SetlistGroup component
 *
 * Displays a collapsible list of setlists under one heading: a month, or the upcoming ones.
 */
export class SetlistGroup extends LitElement {
  static override properties = {
    heading: { type: String },
    setlists: { type: Array, attribute: false },
    expanded: { type: Boolean, reflect: true },
  }

  declare heading: string
  declare setlists: SetlistRow[]
  declare expanded: boolean

  constructor() {
    super()
    this.heading = ''
    this.setlists = []
    this.expanded = false
  }

  static override styles = css`
    :host {
      display: block;
      /* so that the rows can ask how wide the list is (the tag moves under the song count when it is narrow) */
      container-type: inline-size;
    }

    .group-section {
      border: 2px solid var(--border-light, #ecf0f1);
      border-radius: 8px;
      overflow: hidden;
      background: var(--bg-secondary, #ffffff);
    }

    .group-header {
      width: 100%;
      padding: 1rem 2rem;
      background-color: var(--header-bg, #2c3e50);
      color: var(--header-text, #ecf0f1);
      border: none;
      font-size: var(--font-ui);
      font-weight: 600;
      cursor: pointer;
      text-align: left;
      display: flex;
      align-items: center;
      transition: background-color 0.2s;
      min-height: 70px;
    }

    .group-header:hover {
      filter: brightness(1.1);
    }

    .group-header::after {
      content: '▼';
      margin-left: auto;
      transition: transform 0.3s;
    }

    :host([expanded]) .group-header::after {
      transform: rotate(-180deg);
    }

    .group-list {
      display: none;
      flex-direction: column;
    }

    :host([expanded]) .group-list {
      display: flex;
    }

    .setlist-button {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.2rem 2rem;
      background-color: var(--bg-secondary, white);
      border: none;
      border-bottom: 1px solid var(--border-light, #ecf0f1);
      font-size: var(--font-ui);
      color: var(--text-color, #2c3e50);
      text-decoration: none;
      min-height: 70px;
      transition: background-color 0.2s;
    }

    .setlist-button:last-child {
      border-bottom: none;
    }

    .setlist-button:hover {
      background-color: var(--bg-tertiary, #f9f9f9);
    }

    .setlist-text {
      flex: 1;
    }

    .setlist-name {
      font-weight: 600;
    }

    setlist-sync-mark {
      margin-left: 0.4rem;
      vertical-align: middle;
    }

    .setlist-meta {
      display: block;
      font-size: var(--font-ui-small);
      color: var(--text-secondary, #5f6b6d);
    }

    .setlist-end {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }

    /* The team, in the one colour it was given */
    .setlist-space {
      padding: 0.1rem 0.6rem;
      border-radius: 1rem;
      background: var(--tag, var(--text-secondary, #5f6b6d));
      color: var(--tag-text, #fff);
      font-size: 0.75rem;
      font-weight: 600;
      line-height: 1.4;
      text-align: right;
      white-space: nowrap;
    }

    .setlist-song-count {
      font-size: var(--font-ui-small);
      color: var(--text-secondary, #5f6b6d);
      white-space: nowrap;
    }

    /* Narrow: less room at the sides (the text needs it), and the team's tag goes under the song count, the two stacked and
       right-aligned, and gives its name room to wrap */
    @container (max-width: 30rem) {
      .group-header {
        padding-left: 0.75rem;
        padding-right: 0.75rem;
      }

      .setlist-button {
        padding-left: 0.75rem;
        padding-right: 0.75rem;
      }

      .setlist-end {
        flex-direction: column-reverse;
        align-items: flex-end;
        gap: 0.25rem;
      }

      .setlist-space {
        max-width: 10rem;
        white-space: normal;
        overflow-wrap: anywhere;
        /* two even lines ("Gateway Leeds / Worship Team"), not a long one and an orphan; where it is not known (Safari before
           17.5) the name wraps as it would, which is only less tidy */
        text-wrap: balance;
        text-align: center;
      }
    }
  `

  toggleExpand() {
    this.expanded = !this.expanded
  }

  _renderSetlistRow(setlist: SetlistRow) {
    const url = setlist.url || `/setlist/${setlist.id}`
    const name = setlist.displayName || setlist.name || ''
    const songCount =
      typeof setlist.songCount === 'number'
        ? setlist.songCount
        : setlist.songs
          ? setlist.songs.length
          : 0

    const type = setlist.type && setlist.type !== SETLIST_TYPES.OTHER ? setlist.type : ''
    const meta = [
      setlist.leader ? html`<span class="setlist-leader">${setlist.leader}</span>` : '',
      type ? html`<span class="setlist-type">${type}</span>` : '',
    ].filter(Boolean)
    for (let at = meta.length - 1; at > 0; at--) meta.splice(at, 0, html` · `)

    return html`
      <a class="setlist-button" href=${url}>
        <span class="setlist-text">
          <span class="setlist-name">${name}</span>
          ${setlist.sync ? html`<setlist-sync-mark .sync=${setlist.sync}></setlist-sync-mark>` : ''}
          ${meta.length ? html`<span class="setlist-meta">${meta}</span>` : ''}
        </span>
        <span class="setlist-end">
          ${
            setlist.space
              ? html`<span class="setlist-space" style=${styleMap({ '--tag': setlist.spaceColour ?? '', '--tag-text': readableOn(setlist.spaceColour ?? '') })}>${setlist.space}</span>`
              : ''
          }
          <span class="setlist-song-count"> ${songCount} song${songCount === 1 ? '' : 's'} </span>
        </span>
      </a>
    `
  }

  override render() {
    return html`
      <div class="group-section">
        <button
          class="group-header"
          @click=${this.toggleExpand}
          aria-expanded=${this.expanded ? 'true' : 'false'}
        >
          ${this.heading}
        </button>
        <div class="group-list">${this.setlists.map(setlist => this._renderSetlistRow(setlist))}</div>
      </div>
    `
  }
}

customElements.define('setlist-group', SetlistGroup)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-group': SetlistGroup
  }
}
