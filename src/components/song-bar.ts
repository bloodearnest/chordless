import { css, html, LitElement, nothing } from 'lit'
import { type Run, shortSummaryOf, summaryOf } from '../js/chart/song-structures.ts'
import type { IconName } from '../js/icons.ts'
import { getActivePadSet } from '../js/media/pad-set-service.ts'
import { t } from '../js/text.ts'
import './bar-button.ts'
import type { BarMenuChooseEvent, BarOption } from './bar-menu.ts'
import './bar-menu.ts'
import type { OptionPicker } from './option-picker.ts'
import { barStyles } from './shared-styles.ts'
import { AnnotationRequestEvent } from './song-section.ts'
import {
  PadSetChoiceEvent,
  type SongDisplay,
  SongDisplayChangeEvent,
} from './song-settings-popover.ts'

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

/** How the song is shown: its icon, and its name in the list */
const SHOW: Record<SongDisplay, { icon: IconName; name: () => string }> = {
  lyrics: { icon: 'lyrics', name: () => t('settings-display-lyrics') },
  chords: { icon: 'chords', name: () => t('settings-display-chords') },
  both: { icon: 'lyrics-chords', name: () => t('song-bar-show-both') },
  sheet: { icon: 'treble-clef', name: () => t('settings-display-sheet') },
}

/** One of the bar's lists: its button, what it is called, what is chosen, and its choices */
interface Menu {
  id: string
  icon: IconName
  heading: string
  /** The button's name, with what is chosen */
  label: (value: string) => string
  /** What is chosen, on the button whatever the room (the capo's and pitch's); the rest's is beside it where there is room */
  shown?: string
  current: string
  options: BarOption[]
  choose: (value: string) => void
}

type Picker = OptionPicker<string | number>

/**
 * The bar under a song's header, in edit mode: what is about the whole song and is not its key. On the left, what
 * everyone has: for a leader (one who controls the setlist) the song's structure in the setlist (docs/RECONCILE.md, "Structures") and
 * its variant, and the song itself. On the right, each person's own: an annotation on the whole song (theirs alone unless its editor is
 * told otherwise), how the song is shown, and their capo, instrument pitch and pads where those are turned on. Each is a <bar-button>,
 * and each person's own a <bar-menu>, which opens a list of its choices.
 *
 * The capo and pitch are the page's own selectors, slotted in (and not shown): their choices are offered here, and a choice is made
 * through them, so the page hears it as it always has.
 *
 * Usage:
 *   <song-bar slot="bar" ?edit-mode=${…}><capo-selector slot="capo"></capo-selector><pitch-selector slot="pitch"></pitch-selector></song-bar>
 *
 * @fires SongBarStructureEvent - The structure button was pressed
 * @fires SongBarVersionEvent - The version button was pressed
 * @fires SongBarEditEvent - The edit button was pressed
 * @fires AnnotationRequestEvent - The annotation button was pressed (for the song: sectionIndex 0, place 'song')
 * @fires SongDisplayChangeEvent - Another way to show the song was chosen
 * @fires PadSetChoiceEvent - Other pads were chosen for the song (undefined: the usual)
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
    annotated: { attribute: false },
    annotatable: { attribute: false },
    leader: { attribute: false },
    team: { attribute: false },
    forEveryone: { attribute: false },
    editForEveryone: { attribute: false },
    capo: { attribute: false },
    pitch: { attribute: false },
    pads: { attribute: false },
    padSets: { attribute: false },
    padSetId: { attribute: false },
  }

  declare editMode: boolean
  /** The song shown, by its place in the setlist (for its annotation) */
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
  /** The song has an annotation on the whole of it that the person can change: the button to add one is not offered */
  declare annotated: boolean
  /** The song takes annotations: one of a setlist does, and one looked at in the library has nowhere to keep them */
  declare annotatable: boolean
  /** The person controls the setlist: its structure is theirs to set */
  declare leader: boolean
  /** Other people have the setlist too: the lists of what is each person's own say so */
  declare team: boolean
  /** What is changed of the song in the setlist (its structure, its variant), others have too */
  declare forEveryone: boolean
  /** What is changed of the song itself, others with the library have too */
  declare editForEveryone: boolean
  /** Each shown only where turned on (preferences; the media player and its pads) */
  declare capo: boolean
  declare pitch: boolean
  declare pads: boolean
  declare padSets: { id: string; name: string }[]
  declare padSetId: string | undefined

  constructor() {
    super()
    this.editMode = false
    this.songIndex = -1
    this.display = 'both'
    this.sheetUnavailable = false
    this.structure = null
    this.hasForm = false
    this.annotated = false
    this.annotatable = true
    this.hasVersions = false
    this.editable = false
    this.leader = false
    this.team = false
    this.forEveryone = false
    this.editForEveryone = false
    this.capo = false
    this.pitch = false
    this.pads = false
    this.padSets = []
    this.padSetId = undefined
  }

  static override styles = [
    barStyles,
    css`
      /* (only in edit mode, and on a song) */
      :host([hidden]),
      :host(:not([edit-mode])) {
        display: none;
      }
      .slots {
        display: none;
      }
    `,
  ]

  /** A selector slotted in (capo, pitch), whose choices the bar offers */
  _picker(name: 'capo' | 'pitch'): Picker | null {
    const slot = this.shadowRoot?.querySelector<HTMLSlotElement>(`slot[name="${name}"]`)
    return (slot?.assignedElements()[0] as Picker | undefined) ?? null
  }

  _pickerMenu(
    name: 'capo' | 'pitch',
    heading: string,
    label: (value: string) => string
  ): Menu | null {
    const picker = this._picker(name)
    if (!picker) return null
    return {
      id: name,
      icon: name,
      heading,
      label,
      shown: String(picker.shown()),
      current: String(picker.value),
      options: picker.choices().map(option => ({
        value: String(option.value),
        label: option.label,
        hint: option.hint,
      })),
      choose: value => {
        const option = picker.choices().find(each => String(each.value) === value)
        if (option) picker.pick(option.value)
      },
    }
  }

  _menus(): Menu[] {
    const menus: Menu[] = [
      {
        id: 'show',
        icon: SHOW[this.display || 'both'].icon,
        heading: t('song-bar-show-heading'),
        label: value => t('song-bar-show', { value }),
        current: this.display,
        options: (Object.keys(SHOW) as SongDisplay[]).map(value => ({
          value,
          label: SHOW[value].name(),
          icon: SHOW[value].icon,
          // (a song with no lead sheet cannot be shown as one)
          disabled: value === 'sheet' && this.sheetUnavailable,
          hint: value === 'sheet' && this.sheetUnavailable ? t('leadsheet-none') : '',
        })),
        choose: value => this.dispatchEvent(new SongDisplayChangeEvent(value as SongDisplay)),
      },
    ]
    const capo = this.capo
      ? this._pickerMenu('capo', t('selector-capo'), value => t('song-bar-capo', { value }))
      : null
    if (capo) menus.push(capo)
    const pitch = this.pitch
      ? this._pickerMenu('pitch', t('selector-instrument'), value => t('song-bar-pitch', { value }))
      : null
    if (pitch) menus.push(pitch)
    if (this.pads) {
      menus.push({
        id: 'pads',
        icon: 'music',
        heading: t('song-bar-pads-heading'),
        label: value => t('song-bar-pads', { value }),
        current: this.padSetId ?? '',
        options: [
          { value: '', label: t('song-bar-pads-usual'), hint: getActivePadSet()?.name ?? '' },
          ...this._padSets().map(set => ({ value: set.id, label: set.name })),
        ],
        choose: value => this.dispatchEvent(new PadSetChoiceEvent(value || undefined)),
      })
    }
    return menus
  }

  /** The pad sets to choose from: one chosen that is no longer on the device is still there, so it can be seen and undone */
  _padSets(): { id: string; name: string }[] {
    const missing = this.padSetId && !this.padSets.some(set => set.id === this.padSetId)
    return missing
      ? [...this.padSets, { id: this.padSetId as string, name: t('settings-pad-missing') }]
      : this.padSets
  }

  _renderMenu(menu: Menu) {
    const chosen = menu.options.find(option => option.value === menu.current)
    const said = chosen?.label ?? (menu.id === 'show' ? t('song-bar-show-mixed') : menu.current)
    return html`<bar-menu
      data-menu=${menu.id}
      .icon=${menu.icon}
      .label=${menu.label(said)}
      .value=${menu.shown ?? ''}
      .words=${menu.shown === undefined ? said : ''}
      .heading=${menu.heading}
      .justYou=${this.team}
      .current=${menu.current}
      .options=${menu.options}
      @bar-menu:choose=${(event: BarMenuChooseEvent) => {
        event.stopPropagation()
        menu.choose(event.value)
      }}
    ></bar-menu>`
  }

  override render() {
    const structure = this.structure
    return html`
      <div class="bar" role="toolbar" aria-label=${t('song-bar-label')}>
        <div class="group">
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
            this.hasVersions
              ? html`<bar-button
                data-menu="version"
                icon="versions"
                ?everyone=${this.forEveryone}
                .label=${t('song-bar-version-label')}
                .words=${t('song-bar-version')}
                @click=${() => this.dispatchEvent(new SongBarVersionEvent())}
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
        </div>
        <div class="group mine">
          ${
            this.annotated || !this.annotatable
              ? nothing
              : html`<bar-button
                data-menu="annotation"
                icon="annotation-add"
                .label=${t('song-bar-annotation-label')}
                .words=${t('song-bar-annotation')}
                @click=${(event: Event) =>
                  this.dispatchEvent(
                    new AnnotationRequestEvent(
                      { songIndex: this.songIndex, sectionIndex: 0 },
                      { place: 'song' },
                      event.currentTarget as HTMLElement
                    )
                  )}
              ></bar-button>`
          }
          ${this._menus().map(menu => this._renderMenu(menu))}
        </div>
      </div>
      <div class="slots" @option-picker:value=${() => this.requestUpdate()}>
        <slot name="capo" @slotchange=${() => this.requestUpdate()}></slot>
        <slot name="pitch" @slotchange=${() => this.requestUpdate()}></slot>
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
  }
}
