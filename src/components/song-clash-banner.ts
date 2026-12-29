import { css, html, LitElement } from 'lit'
import { buildUrl } from '../js/app/router.ts'
import { t } from '../js/text.ts'

/**
 * Over a song that was changed on this device and in the library: a link to the page where the person chooses which version to
 * use (docs/SONG_CLASH.md). It does not take the song away: the song below is this device's own version, as it was.
 */
export class SongClashBanner extends LitElement {
  static override properties = { uuid: { type: String } }

  declare uuid: string

  constructor() {
    super()
    this.uuid = ''
  }

  static override styles = css`
    :host {
      display: block;
    }
    a {
      display: flex;
      align-items: center;
      min-height: 44px;
      padding: 0.6rem 0.9rem;
      box-sizing: border-box;
      border-left: 4px solid var(--color-warning, #b24a00);
      background: color-mix(in srgb, var(--color-warning, #b24a00) 12%, transparent);
      color: inherit;
      font-size: var(--font-ui-small, 0.9rem);
      font-weight: 600;
      text-decoration: none;
    }
    a:hover {
      text-decoration: underline;
    }
    a:focus-visible {
      outline: 2px solid var(--focus-ring, #3498db);
      outline-offset: -2px;
    }
  `

  override render() {
    return html`<a href=${buildUrl({ name: 'song-clash', songUuid: this.uuid })}>${t('song-clash-banner')}</a>`
  }
}
customElements.define('song-clash-banner', SongClashBanner)

declare global {
  interface HTMLElementTagNameMap {
    'song-clash-banner': SongClashBanner
  }
}
