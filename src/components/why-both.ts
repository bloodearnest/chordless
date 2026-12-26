import { css, html, LitElement } from 'lit'
import { t } from '../js/text.ts'

/**
 * "Why both?": why a song from SongSelect needs its ChordPro and its lead sheet (docs/IMPORT_WIZARD.md, "What was decided", 2), opened where
 * it is asked, so that what it is about is still seen.
 *
 * Usage:
 *   <why-both></why-both>
 */
export class WhyBoth extends LitElement {
  static override styles = css`
    :host {
      display: block;
      font-size: var(--font-ui-small);
    }

    summary {
      width: fit-content;
      padding: 0.4rem 0;
      color: var(--color-primary, #2477ad);
      cursor: pointer;
    }

    summary:focus-visible {
      outline: 2px solid var(--focus-ring, #3498db);
      outline-offset: 2px;
    }

    p {
      margin: 0 0 0.5rem;
      color: var(--text-secondary);
    }
  `

  override render() {
    return html`<details>
      <summary>${t('why-both')}</summary>
      <p>${t('why-both-text')}</p>
    </details>`
  }
}
customElements.define('why-both', WhyBoth)

declare global {
  interface HTMLElementTagNameMap {
    'why-both': WhyBoth
  }
}
