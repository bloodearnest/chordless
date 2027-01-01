import { css, html, LitElement, nothing } from 'lit'
import { type Run, shortSummaryOf, summaryOf } from '../js/chart/song-structures.ts'
import type { IconName } from '../js/icons.ts'
import { t } from '../js/text.ts'
import './bar-button.ts'
import type { BarMenuChooseEvent } from './bar-menu.ts'
import './bar-menu.ts'
import { barStyles } from './shared-styles.ts'
import { CueRequestEvent } from './song-section.ts'

/** The song structure button was pressed (a leader's: docs/RECONCILE.md, "Structures") */
export class SongBarStructureEvent extends Event {
  static readonly type = 'song-bar:structure'
  constructor() {
    super(SongBarStructureEvent.type, { bubbles: true, composed: true })
  }
}

/** The version button was pressed: which of the song's versions the setlist plays (docs/SONG_VERSIONS.md) */
export class SongBarVersionEvent extends Event {
  static readonly type = 'song-bar:version'
  constructor() {
    super(SongBarVersionEvent.type, { bubbles: true, composed: true })
  }
}

/** The edit button was pressed: the song's words and chords are to be changed */
export class SongBarEditEvent extends Event {
  static readonly type = 'song-bar:edit'
  constructor() {
    super(SongBarEditEvent.type, { bubbles: true, composed: true })
  }
}

/** How a whole song is shown: its lyrics, its chords, both, or its lead sheet */
export type SongDisplay = 'lyrics' | 'chords' | 'both' | 'sheet'

/** One of the ways to show the song was chosen */
export class SongDisplayChangeEvent extends Event {
  static readonly type = 'song-bar:display-change'
  readonly display: SongDisplay
  constructor(display: SongDisplay) {
    super(SongDisplayChangeEvent.type, { bubbles: true, composed: true })
    this.display = display
  }
}

/** How the song is shown: its icon, and its name in the list */
const SHOW: Record<SongDisplay, { icon: IconName; name: () => string }> = {
  lyrics: { icon: 'lyrics', name: () => t('settings-display-lyrics') },
  chords: { icon: 'chords', name: () => t('settings-display-chords') },
  both: { icon: 'lyrics-chords', name: () => t('song-bar-show-both') },
  sheet: { icon: 'treble-clef', name: () => t('settings-display-sheet') },
}

/**
 * The bar under a song's header, in edit mode: what is about the whole song and is not its key. On the left, what
 * everyone has: the song's version (and, from there, the song itself), and for a leader (one who controls the setlist) its structure in the
 * setlist (docs/RECONCILE.md, "Structures") and the note on the whole song. In the library, the song itself. On the right, each
 * person's own: how the song is shown. (What it is played in, the capo and instrument pitch too, is in the header above: <musical-metadata-display>.
 * The pads a song plays with are chosen in the media player.)
 *
 * Usage:
 *   <song-bar slot="bar" ?edit-mode=${…}></song-bar>
 *
 * @fires SongBarStructureEvent - The structure button was pressed
 * @fires SongBarVersionEvent - The version button was pressed
 * @fires SongBarEditEvent - The edit button was pressed
 * @fires CueRequestEvent - The cue button was pressed (for the song: sectionIndex 0, place 'song')
 * @fires SongDisplayChangeEvent - Another way to show the song was chosen
 */
export class SongBar extends LitElement {
  static override properties = {
    editMode: { type: Boolean, attribute: 'edit-mode', reflect: true },
    songIndex: { attribute: false },
    display: { attribute: false },
    sheetUnavailable: { attribute: false },
    structure: { attribute: false },
    hasForm: { attribute: false },
    hasVersions: { attribute: false },
    editable: { attribute: false },
    editsInVersions: { attribute: false },
    hasNote: { attribute: false },
    leader: { attribute: false },
    team: { attribute: false },
    forEveryone: { attribute: false },
    editForEveryone: { attribute: false },
  }

  declare editMode: boolean
  /** The song shown, by its place in the setlist (for its cue) */
  declare songIndex: number
  /** How the song is shown: '' where its sections are shown different ways */
  declare display: SongDisplay | ''
  /** The song has no lead sheet (or it is being looked for): it cannot be shown */
  declare sheetUnavailable: boolean
  /** The song's structure in the setlist, as runs of its sections; none where a leader has not set one */
  declare structure: Run[] | null
  /** The song has structures to start from (a form): the structure button is offered */
  declare hasForm: boolean
  /** The song has another version, and which one the setlist plays is the person's to set: the version button is offered */
  declare hasVersions: boolean
  /** The person may change the song's words and chords: the edit button is offered */
  declare editable: boolean
  /** The same where it is offered with the song's versions: their button is there for a song with only one */
  declare editsInVersions: boolean
  /** The song has a note on the whole of it: the button changes it, and does not add another */
  declare hasNote: boolean
  /** The person controls the setlist: its structure, and a cue on the whole song, are theirs to set */
  declare leader: boolean
  /** Other people have the setlist too: the lists of what is each person's own say so */
  declare team: boolean
  /** What is changed of the song in the setlist (its structure, its version, a cue on the whole of it), others have too */
  declare forEveryone: boolean
  /** What is changed of the song itself, others with the library have too */
  declare editForEveryone: boolean

  constructor() {
    super()
    this.editMode = false
    this.songIndex = -1
    this.display = 'both'
    this.sheetUnavailable = false
    this.structure = null
    this.hasForm = false
    this.hasNote = false
    this.hasVersions = false
    this.editable = false
    this.editsInVersions = false
    this.leader = false
    this.team = false
    this.forEveryone = false
    this.editForEveryone = false
  }

  static override styles = [
    barStyles,
    css`
      /* (only in edit mode, and on a song) */
      :host([hidden]),
      :host(:not([edit-mode])) {
        display: none;
      }
    `,
  ]

  /** How the song is shown: each person's own */
  #renderShow() {
    const said = this.display ? SHOW[this.display].name() : t('song-bar-show-mixed')
    return html`<bar-menu
      data-menu="show"
      .icon=${SHOW[this.display || 'both'].icon}
      .label=${t('song-bar-show', { value: said })}
      .words=${said}
      .heading=${t('song-bar-show-heading')}
      .justYou=${this.team}
      .current=${this.display}
      .options=${(Object.keys(SHOW) as SongDisplay[]).map(value => {
        // (a song with no lead sheet cannot be shown as one)
        const disabled = value === 'sheet' && this.sheetUnavailable
        return {
          value,
          label: SHOW[value].name(),
          icon: SHOW[value].icon,
          disabled,
          hint: disabled ? t('leadsheet-none') : '',
        }
      })}
      @bar-menu:choose=${(event: BarMenuChooseEvent) => {
        event.stopPropagation()
        this.dispatchEvent(new SongDisplayChangeEvent(event.value as SongDisplay))
      }}
    ></bar-menu>`
  }

  override render() {
    const structure = this.structure
    return html`
      <div class="bar" role="toolbar" aria-label=${t('song-bar-label')}>
        <div class="group">
          ${
            this.hasVersions || this.editsInVersions
              ? html`<bar-button
                data-menu="version"
                icon="versions"
                ?everyone=${this.forEveryone}
                .label=${t(this.editsInVersions ? 'song-bar-version-edit-label' : 'song-bar-version-label')}
                .words=${t('song-bar-version')}
                @click=${() => this.dispatchEvent(new SongBarVersionEvent())}
              ></bar-button>`
              : nothing
          }
          ${
            this.leader && this.hasForm
              ? html`<bar-button
                data-menu="structure"
                icon="structure"
                ?everyone=${this.forEveryone}
                .label=${structure ? t('song-structure-label', { summary: summaryOf(structure) }) : t('song-structure')}
                .words=${structure ? shortSummaryOf(structure) : t('song-bar-structure')}
                @click=${() => this.dispatchEvent(new SongBarStructureEvent())}
              ></bar-button>`
              : nothing
          }
          ${
            this.editable
              ? html`<bar-button
                data-menu="edit"
                icon="edit"
                ?everyone=${this.editForEveryone}
                .label=${t('song-bar-edit-label')}
                .words=${t('song-bar-edit')}
                @click=${() => this.dispatchEvent(new SongBarEditEvent())}
              ></bar-button>`
              : nothing
          }
          ${
            this.leader
              ? html`<bar-button
                data-menu="note"
                icon="note-add"
                ?everyone=${this.forEveryone}
                .label=${t(this.hasNote ? 'song-bar-note-change-label' : 'song-bar-note-label')}
                .words=${t('song-bar-note')}
                @click=${(event: Event) =>
                  this.dispatchEvent(
                    new CueRequestEvent(
                      { songIndex: this.songIndex, sectionIndex: 0 },
                      { place: 'song' },
                      event.currentTarget as HTMLElement
                    )
                  )}
              ></bar-button>`
              : nothing
          }
        </div>
        <div class="group mine">
          ${this.#renderShow()}
        </div>
      </div>
    `
  }
}

customElements.define('song-bar', SongBar)

declare global {
  interface HTMLElementTagNameMap {
    'song-bar': SongBar
  }
  interface GlobalEventHandlersEventMap {
    [SongBarStructureEvent.type]: SongBarStructureEvent
    [SongBarVersionEvent.type]: SongBarVersionEvent
    [SongBarEditEvent.type]: SongBarEditEvent
    [SongDisplayChangeEvent.type]: SongDisplayChangeEvent
  }
}
