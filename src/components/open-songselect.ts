import { css, html, LitElement } from 'lit'
import { songSelectLink } from '../js/library/songselect-link.ts'
import { t } from '../js/text.ts'

/**
 * A link to SongSelect that is not for a song Chordless has: its front page, or its search for `search`, what the
 * person has typed so far (a CCLI number goes to the song's own page).
 *
 * It opens in a new window, so what is on the page stays as it is. In the installed app on Android that is a browser
 * over the app, which closes back to where the person was: nothing here asks for it, any link out of the app does it.
 *
 * Usage:
 *   <open-songselect .search=${typed}></open-songselect>
 */
export class OpenSongSelect extends LitElement {
  static override properties = {
    search: { type: String },
  }

  /** What to look for: a title, or a CCLI number. Nothing, for SongSelect's front page */
  declare search: string

  static override styles = css`
    :host {
      display: block;
      overflow-wrap: anywhere;
    }

    a {
      color: var(--color-primary, #2477ad);
    }
  `

  constructor() {
    super()
    this.search = ''
  }

  override render() {
    const title = this.search.trim()
    return html`<a href=${songSelectLink({ ccli: title, title })} target="_blank" rel="noopener"
      >${title ? t('songselect-find-typed', { title }) : t('songselect-open')}</a
    >`
  }
}
customElements.define('open-songselect', OpenSongSelect)

declare global {
  interface HTMLElementTagNameMap {
    'open-songselect': OpenSongSelect
  }
}
