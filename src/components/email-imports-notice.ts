import { css, html, LitElement, nothing } from 'lit'
import { emailImports, type WaitingImport } from '../js/email-imports.ts'
import { getSignedInUser } from '../js/people.ts'
import { t } from '../js/text.ts'

/**
 * On the setlists page: a link to the setlists read from forwarded emails that wait for the signed-in account
 * (worker/src/email-imports.ts), when there are any. Looked for when the page opens, comes back into view, or goes
 * back online; nothing is shown when there are none, nobody is signed in, or the Worker cannot be asked.
 */
export class EmailImportsNotice extends LitElement {
  static override properties = {
    _count: { state: true },
  }

  declare _count: number

  /** The Worker's list and who is signed in (a test gives its own) */
  list: () => Promise<WaitingImport[]> = emailImports.list
  signedInUser: () => Promise<{ email: string } | null> = getSignedInUser

  constructor() {
    super()
    this._count = 0
  }

  static override styles = css`
    :host { display: block; }
    a {
      display: block;
      margin: 0 0 1rem;
      padding: 0.75rem 1rem;
      border: 2px solid var(--primary-color, #3498db);
      border-radius: 10px;
      color: inherit;
      text-decoration: none;
      font-weight: 600;
    }
  `

  #onReturn = (): void => {
    if (document.visibilityState === 'visible') void this.look()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    document.addEventListener('visibilitychange', this.#onReturn)
    window.addEventListener('online', this.#onReturn)
    void this.look()
  }

  override disconnectedCallback(): void {
    document.removeEventListener('visibilitychange', this.#onReturn)
    window.removeEventListener('online', this.#onReturn)
    super.disconnectedCallback()
  }

  /** Ask how many are waiting */
  async look(): Promise<void> {
    try {
      this._count = (await this.signedInUser()) ? (await this.list()).length : 0
    } catch (error) {
      // (offline, or the Worker is down: the import page says so when it is opened)
      console.warn('[EmailImport] Could not look for setlists from email:', error)
    }
  }

  override render() {
    if (!this._count) return nothing
    return html`<a href="/import-setlist">${t('home-email-imports', { count: this._count })}</a>`
  }
}
customElements.define('email-imports-notice', EmailImportsNotice)

declare global {
  interface HTMLElementTagNameMap {
    'email-imports-notice': EmailImportsNotice
  }
}
