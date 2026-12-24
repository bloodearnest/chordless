import { css, html, LitElement } from 'lit'
import type { Progress } from '../js/speed-test/setlist-run.ts'
import { t } from '../js/text.ts'

/**
 * What the speed test (docs/SPEED_TEST.md) shows over the setlist while it runs through it: how far it has got, and that a
 * touch stops it (anywhere: setlist-run-app.ts listens for it). Small and at the bottom, so that the songs it times are
 * what is on the screen.
 */
export class SpeedTestBanner extends LitElement {
  static override properties = {
    progress: { attribute: false },
  }

  declare progress: Progress | null

  static override styles = css`
    :host {
      position: fixed;
      left: 50%;
      bottom: calc(0.75rem + var(--safe-bottom, 0px));
      transform: translateX(-50%);
      z-index: 1000;
      max-width: calc(100% - 2rem);
      padding: 0.5rem 1rem;
      border-radius: 0.5rem;
      background: var(--header-bg, #2c3e50);
      color: var(--header-text, #fff);
      font-size: var(--font-ui-small);
      text-align: center;
      pointer-events: none;
    }
  `

  constructor() {
    super()
    this.progress = null
  }

  override render() {
    const progress = this.progress
    return html`<span role="status" aria-live="polite"
      >${
        progress
          ? t('speed-test-running', {
              pass: progress.pass,
              passes: progress.passes,
              song: progress.index + 1,
              songs: progress.songs,
            })
          : t('speed-test-opening')
      }</span
    >
    ${t('speed-test-touch-to-stop')}`
  }
}
customElements.define('speed-test-banner', SpeedTestBanner)

declare global {
  interface HTMLElementTagNameMap {
    'speed-test-banner': SpeedTestBanner
  }
}
