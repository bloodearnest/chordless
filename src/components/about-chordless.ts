import { css, html, LitElement } from 'lit'
import { appUpdate, type RunningVersion } from '../js/app/app-update.ts'
import { versionLine } from '../js/app/version-line.ts'
import { rich } from '../js/rich-text.ts'
import { t } from '../js/text.ts'
import { buttonStyles } from './shared-styles.ts'

/**
 * What Chordless is, for someone who has not used it: a musician who was sent a setlist, and pressed "What is
 * Chordless?" on it. How the app is on this device is another page (device-status.ts); only the version is on both,
 * as it is what support asks for.
 */
export class AboutChordless extends LitElement {
  static override properties = {
    _running: { state: true },
  }

  /** The version that is running, once asked */
  declare _running: RunningVersion | null

  static override styles = [
    buttonStyles,
    css`
      :host {
        display: block;
      }

      /* (padding on the host itself is the page stylesheet's to set) */
      .about {
        max-width: 44rem;
        padding: 0.5rem 1rem 0;
        line-height: 1.5;
        overflow-wrap: anywhere;
      }

      h2 {
        font-size: calc(var(--font-ui) * 1.2);
        margin: 0.5rem 0;
      }

      p {
        margin: 0 0 1rem;
      }

      ul {
        display: grid;
        gap: 0.75rem;
        margin: 0 0 1.5rem;
        padding-left: 1.25rem;
      }

      .btn {
        text-decoration: none;
      }

      .made {
        margin-top: 1.5rem;
      }

      .version {
        font-size: var(--font-ui-small);
        color: var(--text-secondary, #5f6b6d);
      }
    `,
  ]

  constructor() {
    super()
    this._running = null
  }

  override connectedCallback() {
    super.connectedCallback()
    void appUpdate.runningVersion().then(running => {
      this._running = running
    })
  }

  override render() {
    const strong = { strong: (words: string) => html`<strong>${words}</strong>` }
    return html`
      <div class="about">
      <h2>${t('share-what')}</h2>
      <p id="about-blurb">${t('about-blurb')}</p>
      <ul>
        <li>${rich('about-point-sent', undefined, strong)}</li>
        <li>${rich('about-point-yours', undefined, strong)}</li>
        <li>${rich('about-point-touch', undefined, strong)}</li>
        <li>${rich('about-point-offline', undefined, strong)}</li>
        <li>${rich('about-point-church', undefined, strong)}</li>
      </ul>
      <a class="btn primary" id="about-open" href="/">${t('about-open')}</a>
      <p class="made">${t('about-made-by')}</p>
      <p class="version">
        ${
          // (not known until the worker has been asked, or at all where there is none)
          this._running ? html`<span id="app-version">${versionLine(this._running)}</span>.` : ''
        }
        ${rich('about-device-link', undefined, { device: words => html`<a href="/device">${words}</a>` })}
      </p>
      <p class="version" id="about-trademarks">${t('about-trademarks')}</p>
      </div>
    `
  }
}

customElements.define('about-chordless', AboutChordless)

declare global {
  interface HTMLElementTagNameMap {
    'about-chordless': AboutChordless
  }
}
