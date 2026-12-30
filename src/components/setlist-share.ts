import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import qrcode from 'qrcode-generator'
import { workerConnection } from '../js/account/worker-connection.ts'
import type { Setlist } from '../js/data-types.ts'
import type { ChordlessDB } from '../js/db.ts'
import { rich } from '../js/rich-text.ts'
import { type ListedSong, songListHtml, songListText } from '../js/setlist/song-list-text.ts'
import {
  createServerShare,
  findServerShare,
  type ServerShare,
  stopServerShare,
} from '../js/share/server-share.ts'
import { setlistLink } from '../js/share/setlist-link.ts'
import { getSpaceById, onChordless, syncsBack } from '../js/spaces/space.ts'
import { t } from '../js/text.ts'
import { formatSetlistDate, setlistTitle } from '../js/utils/date-utils.ts'
import { errorMessage, failedWith } from '../js/utils/errors.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import './icon.ts'
import { buttonStyles } from './shared-styles.ts'

/** Where the app lives, whatever host this copy runs on (localhost in development) */
const APP_URL = 'https://chordless.app'

/** The setlist was shared, updated or stopped: its `share` has changed */
export class SetlistShareChangeEvent extends Event {
  static readonly type = 'setlist-share:change'
  constructor() {
    super(SetlistShareChangeEvent.type, { bubbles: true, composed: true })
  }
}

/** Print was pressed: the dialog has closed, and the page opens the print dialog */
export class SetlistSharePrintEvent extends Event {
  static readonly type = 'setlist-share:print'
  constructor() {
    super(SetlistSharePrintEvent.type, { bubbles: true, composed: true })
  }
}

/** A QR code for some text, as an image the page can show (black on white, whatever the theme) */
export function qrDataUrl(text: string): string {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  return qr.createDataURL(8, 4)
}

/**
 * Sharing a setlist by link (docs/SHARING.md): make the link, show it with a QR code
 * for the room, copy or send it, and stop sharing. The Worker keeps the share, and the link
 * always shows the setlist as it is, so there is nothing to update.
 *
 * It is a modal. The page opens it from the header's share button (show()), and listens for the
 * change event. Printing is offered here too, as another way to give the setlist to someone: the page opens the print
 * dialog for the print event (docs/PRINTING.md). Needs the setlist and the space's database; whoever may change the setlist may
 * share it.
 */
export class SetlistShare extends LitElement {
  /** How long "Copied" is shown (a property for tests to shorten) */
  static copiedMs = 2000

  static override properties = {
    setlist: { attribute: false },
    db: { attribute: false },
    songs: { attribute: false },
    leader: { type: String },
    linkable: { type: Boolean },
    _mode: { state: true },
    _moved: { state: true },
    _knowsSpace: { state: true },
    _server: { state: true },
    _busy: { state: true },
    _error: { state: true },
    _copied: { state: true },
  }

  static override styles = [
    buttonStyles,
    css`
      :host {
        display: block;
      }

      app-modal::part(body) {
        padding: clamp(0.75rem, 4vw, 2rem);
      }

      section {
        display: flex;
        flex-direction: column;
        gap: 1rem;
        padding-block: 0.75rem;
      }

      p {
        margin: 0;
        font-size: var(--font-ui-small);
        line-height: 1.4;
      }

      .note {
        opacity: 0.7;
      }

      .error {
        color: var(--color-danger, #e74c3c);
      }

      input {
        width: 100%;
        box-sizing: border-box;
        padding: 0.6rem;
        border-radius: 4px;
        border: 1px solid var(--tint-strong);
        background: var(--tint);
        color: inherit;
        font: inherit;
        font-size: var(--font-ui-small);
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
      }

      a.btn {
        padding-inline: clamp(0.75rem, 3vw, 1.5rem);
        text-decoration: none;
      }

      .actions.center {
        justify-content: center;
      }

      /* Under both tabs: it is neither the link's nor the song list's */
      .print {
        display: flex;
        justify-content: center;
        margin-top: 0.75rem;
        padding-top: 0.75rem;
        border-top: 1px solid var(--tint-strong);
      }

      .link {
        display: flex;
        gap: 0.5rem;
      }

      .link input {
        flex: 1;
        min-width: 0;
      }

      /* On a tall screen give both panels the same space so the modal does not jump. */
      .panels {
        display: grid;
      }

      .panel {
        min-width: 0;
        grid-area: 1 / 1;
      }

      .panel[inert] {
        visibility: hidden;
      }

      .modes {
        display: flex;
        gap: 0.5rem;
        justify-content: center;
      }

      .modes .btn[aria-pressed='true'] {
        background: var(--button-bg);
        color: #fff;
      }

      textarea {
        width: 100%;
        box-sizing: border-box;
        min-height: min(18rem, 32dvh);
        padding: 0.6rem;
        border-radius: 4px;
        border: 1px solid var(--tint-strong);
        background: var(--tint);
        color: inherit;
        font: inherit;
        font-size: var(--font-ui-small);
        resize: vertical;
      }

      details {
        font-size: var(--font-ui-small);
        line-height: 1.4;
      }

      summary {
        cursor: pointer;
        padding-block: 0.5rem;
        font-weight: 600;
      }

      @media (max-height: 48rem) {
        section {
          padding-bottom: 0;
          gap: 0.5rem;
        }

        /* (less in the buttons, for room round the words) */
        .modes .btn,
        .print .btn {
          padding-block: 0.5rem;
        }

        textarea {
          min-height: min(18rem, 28dvh);
        }

        /* An expanded QR code or a resized song list only needs room on its own tab. */
        .panel[inert] {
          display: none;
        }
      }

      ul {
        margin: 0;
        padding-left: 1.25rem;
        font-size: var(--font-ui-small);
        line-height: 1.5;
      }

      img {
        display: block;
        margin-inline: auto;
        width: min(16rem, 100%);
        height: auto;
        image-rendering: pixelated;
        border-radius: 4px;
      }
    `,
  ]

  declare setlist: Setlist | null
  declare db: ChordlessDB | null
  /** The setlist's songs (RuntimeSongs), for the song list */
  declare songs: ListedSong[]
  /** The leader's name, for the song list */
  declare leader: string
  /** The setlist can be shared by link (not for a read-only space) */
  declare linkable: boolean
  declare _mode: 'link' | 'list'
  /** The setlist's space is on Chordless (moved, or a church's team): its links are the Worker's, not Drive's */
  declare _moved: boolean
  /** Whether it is known yet if the space is stored on Chordless (until then the dialog does not say which way to share) */
  declare _knowsSpace: boolean
  declare _busy: boolean
  declare _server: ServerShare | null | undefined
  declare _error: string
  declare _copied: boolean

  _stopModal: Ref<AppModal> = createRef()
  _dialog: Ref<AppModal> = createRef()

  constructor() {
    super()
    this.setlist = null
    this.db = null
    this.songs = []
    this.leader = ''
    this.linkable = true
    this._mode = 'link'
    this._moved = false
    this._knowsSpace = false
    this._server = undefined
    this._busy = false
    this._error = ''
    this._copied = false
  }

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('db')) void this._askSpace()
    if (changed.has('_moved') || changed.has('setlist') || changed.has('linkable'))
      void this._loadServer()
  }

  /** Whether the setlist's space is stored on Chordless: the dialog says nothing of how to share until it is known */
  async _askSpace() {
    const { db } = this
    const space = await getSpaceById(db?.spaceId ?? null)
    // (it may have been given another while this was asked)
    if (db !== this.db) return
    // (a reader's setlist is not linked from: the link would send changes back that are not sent)
    if (space) this.linkable = syncsBack(space)
    this._moved = onChordless(space)
    this._knowsSpace = true
  }

  /** The Worker, for a space stored on Chordless (a test gives its own: the real one needs a session) */
  /* v8 ignore next 2 -- the real connection is the signed-in person's: the calls it makes are tested in server-share.test.ts */
  connection = workerConnection

  /** Make sure the Worker has the setlist before it is shared (a test gives its own) */
  /* v8 ignore next 3 -- needs the account and the database of the device: space-data-runtime is tested above it */
  syncFirst: (spaceId: string) => Promise<void> = async spaceId =>
    (await import('../js/sync/space-data-runtime.ts')).syncSpaceDataFor(spaceId)

  /** Whether the setlist is shared by a link (the share button has a dot for it) */
  get shared(): boolean {
    return Boolean(this._server)
  }

  /** Ask the Worker whether a setlist of a space stored on Chordless is shared (offline, it is not known) */
  async _loadServer() {
    const setlist = this.setlist
    if (!this._moved || !this.linkable || !setlist || !navigator.onLine) return
    try {
      const server = await findServerShare(this.connection(), setlist.id)
      if (this.setlist?.id !== setlist.id || !this.linkable) return
      this._server = server
    } catch (error) {
      // (a setlist the Worker does not have yet is not shared; anything else is not known)
      console.warn('[Share] Could not ask whether it is shared:', errorMessage(error))
      return
    }
    this.dispatchEvent(new SetlistShareChangeEvent())
  }

  override async connectedCallback() {
    super.connectedCallback()
    // (a page gives the database after this; a dialog that is not given one has no space)
    if (!this.db) void this._askSpace()
  }

  /** Make the link, or bring an existing share up to date, and save it on the setlist */
  async _run(work: (setlist: Setlist, db: ChordlessDB) => Promise<void>) {
    const { setlist, db } = this
    if (!setlist || !db || this._busy) return
    this._busy = true
    this._error = ''
    try {
      await work(setlist, db)
    } catch (error) {
      console.error('[Share] Failed:', error)
      this._error = navigator.onLine
        ? failedWith(
            error,
            t('share-failed', { reason: errorMessage(error) }),
            t('share-failed-plain')
          )
        : t('share-offline-note')
    } finally {
      this._busy = false
    }
  }

  _create() {
    return this._run(async (setlist, db) => {
      // (the Worker reads the setlist itself, so it must have the setlist as it is)
      await this.syncFirst(db.spaceId)
      this._server = await createServerShare(this.connection(), setlist.id)
      this.dispatchEvent(new SetlistShareChangeEvent())
    })
  }

  async _stop() {
    if (!(await this._stopModal.value?.ask())) return
    return this._run(async () => {
      if (!this._server) return
      await stopServerShare(this.connection(), this._server.shareId)
      this._server = null
      this.dispatchEvent(new SetlistShareChangeEvent())
    })
  }

  get _url() {
    const setlist = this.setlist
    return this._moved && setlist
      ? setlistLink(location.origin, setlist.id, this.linkable ? this._server?.shareId : undefined)
      : ''
  }

  async _copy() {
    try {
      await navigator.clipboard.writeText(this._url)
      this._copied = true
      setTimeout(() => {
        this._copied = false
      }, SetlistShare.copiedMs)
    } catch {
      // Clipboard access can be refused: the link is in the box, selectable
      this.renderRoot.querySelector('input')?.select()
    }
  }

  /** The setlist's date, name, event and leader, then its songs with their CCLI numbers */
  _songListText(setlist: Setlist) {
    return songListText(this.songs, { date: setlist.date, leader: this.leader })
  }

  /** The first line of the song list ("Songs for Sunday 18th October"): the email's subject */
  _listSubject(setlist: Setlist) {
    return this._songListText(setlist).split('\n')[0]
  }

  /** The email's body: no title line (the subject), links to SongSelect, and a signature */
  _listEmailBody(setlist: Setlist) {
    const list = songListText(
      this.songs,
      { date: setlist.date, leader: this.leader },
      { title: false, links: true }
    )
    return `${list}\n\n--\n${t('share-signature', { url: APP_URL })}\n`
  }

  /**
   * An email with the song list and no address, for the user to fill in. Gmail's compose window
   * where there is no share sheet (a desktop: mailto: does nothing without a mail app set up),
   * else mailto:, which phones and tablets handle.
   */
  _listEmail(setlist: Setlist) {
    const subject = encodeURIComponent(this._listSubject(setlist))
    const body = encodeURIComponent(this._listEmailBody(setlist))
    return typeof navigator.share === 'function'
      ? `mailto:?subject=${subject}&body=${body}`
      : `https://mail.google.com/mail/?view=cm&su=${subject}&body=${body}`
  }

  /** Rich text (titles link to SongSelect) with the plain text as well, where the browser can */
  async _writeList(setlist: Setlist) {
    const text = this._songListText(setlist)
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob(
            [songListHtml(this.songs, { date: setlist.date, leader: this.leader })],
            { type: 'text/html' }
          ),
        }),
      ])
    } catch {
      await navigator.clipboard.writeText(text)
    }
  }

  async _copyList(setlist: Setlist) {
    try {
      await this._writeList(setlist)
      this._copied = true
      setTimeout(() => {
        this._copied = false
      }, SetlistShare.copiedMs)
    } catch {
      // Clipboard access can be refused: the text is in the box, selectable
      this.renderRoot.querySelector('textarea')?.select()
    }
  }

  /** What to say with the link, in a message */
  get _message() {
    const setlist = this.setlist
    if (!setlist) return ''
    return t('share-message', { title: setlistTitle(setlist) })
  }

  /** Where to send people when there is no share sheet (Chrome on Linux has none) */
  get _whatsapp() {
    return `https://wa.me/?text=${encodeURIComponent(`${this._message}\n\n${this._url}`)}`
  }

  /** Gmail's compose window: a mailto: link does nothing on a desktop with no mail app set up */
  get _gmail() {
    const subject = t('share-subject', { title: this.setlist ? setlistTitle(this.setlist) : '' })
    const body = `${this._message}\n\n${this._url}\n`
    return `https://mail.google.com/mail/?view=cm&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  }

  /** The phone's (or the system's) share sheet: WhatsApp, Messages, and so on */
  async _send() {
    try {
      await navigator.share({
        title: t('share-subject', { title: this.setlist ? setlistTitle(this.setlist) : '' }),
        text: this._message,
        url: this._url,
      })
    } catch {
      // Cancelled, or not allowed: nothing to do
    }
  }

  /** Open the dialog */
  show() {
    this._mode = this._moved || this.linkable ? 'link' : 'list'
    this._dialog.value?.show()
  }

  /** (closed first, so that the print dialog gives the focus back to the button that opened this one) */
  _print() {
    this._dialog.value?.close()
    this.dispatchEvent(new SetlistSharePrintEvent())
  }

  override render() {
    const setlist = this.setlist
    if (!setlist) return nothing
    const showLink = this.linkable || this._moved
    return html`
      <app-modal ${ref(this._dialog)} size="large" heading=${t('share-heading')}>
        ${showLink ? this._renderModes() : nothing}
        <div class="panels">
          ${
            showLink
              ? html`<div class="panel" ?inert=${this._mode !== 'link'}>
                  ${this._renderPanel()}
                </div>`
              : nothing
          }
          <div class="panel" ?inert=${showLink && this._mode !== 'list'}>
            ${this._renderList(setlist)}
          </div>
        </div>
        <div class="print">
          <button class="btn" id="print-button" @click=${this._print}>
            <app-icon name="printer" size="18"></app-icon>
            ${t('share-print')}
          </button>
        </div>
      </app-modal>
      <app-modal
        ${ref(this._stopModal)}
        type="confirm"
        size="small"
        heading=${t('confirm-share-stop-heading')}
        confirm-label=${t('confirm-share-stop-button')}
        message=${t('confirm-share-stop-message')}
      ></app-modal>
    `
  }

  /** Link or song list */
  _renderModes() {
    const button = (mode: 'link' | 'list', label: string) => html`
      <button
        class="btn"
        id="mode-${mode}"
        aria-pressed=${this._mode === mode}
        @click=${() => {
          this._mode = mode
          this._copied = false
        }}
      >${label}</button>
    `
    return html`<div class="modes">
      ${button('link', t('share-mode-link'))} ${button('list', t('share-mode-list'))}
    </div>`
  }

  /** The song list to paste (to the media team, say) */
  _renderList(setlist: Setlist) {
    return html`
      <section>
        <p>${t('share-list-text')}</p>
        <textarea readonly aria-label=${t('share-list-label')} .value=${this._songListText(setlist)}></textarea>
        <div class="actions center">
          <button class="btn primary" id="copy-song-list" @click=${() => this._copyList(setlist)}>
            <app-icon name=${this._copied ? 'check' : 'copy'} size="18"></app-icon>
            ${this._copied ? t('storage-copied') : t('share-list-copy')}
          </button>
          <a class="btn" id="email-song-list" href=${this._listEmail(setlist)} target="_blank" rel="noopener">
            ${t('share-list-email')}
          </a>
        </div>
      </section>
    `
  }

  /** What the modal shows */
  _renderPanel() {
    if (!this._knowsSpace)
      return html`<section><p class="note" id="share-checking">${t('share-checking')}</p></section>`
    if (!this._moved) {
      return html`
        <section>
          <p class="note">
            ${rich('share-sign-in', undefined, { account: words => html`<a href="/account">${words}</a>` })}
          </p>
        </section>
      `
    }
    return html`
      <section>
        ${
          this._server && this.linkable
            ? this._renderShared(formatSetlistDate(this._server.expiresAt.slice(0, 10), 'long'))
            : html`
                <p>${t('share-members-only')}</p>
                ${this._renderLink()}
                ${this.linkable ? this._renderGuestAccessOrStatus() : nothing}
              `
        }
        ${this._error ? html`<p class="error" role="alert">${this._error}</p>` : nothing}
      </section>
    `
  }

  _renderGuestAccessOrStatus() {
    if (this._server !== null) {
      return html`<p class="note" id="share-checking">${navigator.onLine ? t('share-checking') : t('share-offline-note')}</p>`
    }
    return html`
      <p>${t('share-link-text')}</p>
      <details ?open=${matchMedia('(min-height: 48rem)').matches}>
        <summary>${t('share-link-point-4')}</summary>
        <ul>
          <li>${t('share-link-point-1')}</li>
          <li>${t('share-link-point-2')}</li>
          <li>${t('share-server-point-3')}</li>
        </ul>
      </details>
      <div class="actions center">
        <button class="btn primary" ?disabled=${this._busy} @click=${this._create}>
          ${this._busy ? t('share-making') : t('share-create')}
        </button>
      </div>
    `
  }

  _renderLink() {
    return html`
      <div class="link">
        <input readonly aria-label=${t('share-link-label')} .value=${this._url} @focus=${(e: FocusEvent) => (e.target as HTMLInputElement).select()} />
        <button class="btn icon-button" aria-label=${t('share-copy-link')} @click=${this._copy}>
          <app-icon name=${this._copied ? 'check' : 'copy'} size="20"></app-icon>
        </button>
      </div>
      <div class="actions center">
        ${
          typeof navigator.share === 'function'
            ? html`<button class="btn primary" id="share-to" @click=${this._send}>${t('share-to')}</button>`
            : html`
              <a class="btn primary" id="share-whatsapp" href=${this._whatsapp} target="_blank" rel="noopener">${t('share-whatsapp')}</a>
              <a class="btn" id="share-gmail" href=${this._gmail} target="_blank" rel="noopener">${t('share-gmail')}</a>
            `
        }
      </div>
      <details ?open=${matchMedia('(min-height: 48rem)').matches}>
        <summary>${t('share-qr')}</summary>
        <img src=${qrDataUrl(this._url)} alt=${t('share-qr')} />
      </details>
    `
  }

  /** The guest link, its QR code and how to stop guest access. */
  _renderShared(ends: string) {
    return html`
      ${this._renderLink()}
      <p class="note">
        ${t('share-server-ends', { date: ends })}
      </p>
      <div class="actions center">
        <button class="btn danger" ?disabled=${this._busy} @click=${this._stop}>${t('confirm-share-stop-button')}</button>
      </div>
    `
  }
}

customElements.define('setlist-share', SetlistShare)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-share': SetlistShare
  }
  interface GlobalEventHandlersEventMap {
    [SetlistSharePrintEvent.type]: SetlistSharePrintEvent
  }
}
