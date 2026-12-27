import { css, html, LitElement } from 'lit'
import { t } from '../js/text.ts'
import './media-player-settings.ts'
import { panelStyles } from './shared-styles.ts'

/**
 * The media player's settings as a page, at /media (docs/ACCOUNT.md, "Pad sets and the media player"):
 * the menu and the player open the same ones in a dialog, over the page being shown. Its switch is at the top, then the click track, then the pads, whose
 * select is also where a new pad set is uploaded.
 */
export class MediaPage extends LitElement {
  static override styles = [
    panelStyles,
    css`
      :host {
        display: block;
      }
      .content {
        padding: 1rem;
        display: flex;
        flex-direction: column;
        gap: 1.25rem;
        max-width: 800px;
        margin: 0 auto;
      }
    `,
  ]

  override render() {
    return html`
      <div class="content">
        <div class="panel">
          <p>${t('media-page-text')}</p>
          <media-player-settings></media-player-settings>
        </div>
      </div>
    `
  }
}
customElements.define('media-page', MediaPage)

declare global {
  interface HTMLElementTagNameMap {
    'media-page': MediaPage
  }
}
