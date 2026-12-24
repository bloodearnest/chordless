import { css, html, LitElement, nothing } from 'lit'
import type { IconName } from '../js/icons.ts'
import { getActivePadSet } from '../js/pad-set-service.ts'
import { type Run, shortSummaryOf, summaryOf } from '../js/song-structures.ts'
import { t } from '../js/text.ts'
import './icon.ts'
import type { OptionPicker } from './option-picker.ts'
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

/** How the song is shown: its icon, and its name in the list */
const SHOW: Record<SongDisplay, { icon: IconName; name: () => string }> = {
  lyrics: { icon: 'lyrics', name: () => t('settings-display-lyrics') },
  chords: { icon: 'chords', name: () => t('settings-display-chords') },
  both: { icon: 'lyrics-chords', name: () => t('song-bar-show-both') },
  sheet: { icon: 'treble-clef', name: () => t('settings-display-sheet') },
}

/** One of the bar's lists: what it is called, what is chosen, and its choices */
interface Menu {
  id: string
  heading: string
  current: string
  options: { value: string; label: string; hint?: string; icon?: IconName; disabled?: boolean }[]
  choose: (value: string) => void
}

type Picker = OptionPicker<string | number>

/**
 * The bar under a song's header, in edit mode: what is about the whole song and is not its key. On the left, an annotation on the
 * whole song (for everyone, by one who may share one, else for the person alone: the editor says), and for a leader (one who controls
 * the setlist) the song's structure in the setlist (docs/RECONCILE.md, "Structures"). On the right, each person's own: how the song
 * is shown, and their capo, instrument pitch and pads where those are turned on. Each is an icon in a box as the header's key is,
 * with its words beside it where there is room (a tablet), and opens a list of its choices, each an icon or a hint and its name.
 *
 * The capo and pitch are the page's own selectors, slotted in (and not shown): their choices are offered here, and a choice is made
 * through them, so the page hears it as it always has.
 *
 * Usage:
 *   <song-bar slot="bar" ?edit-mode=${…}><capo-selector slot="capo"></capo-selector><pitch-selector slot="pitch"></pitch-selector></song-bar>
 *
 * @fires SongBarStructureEvent - The structure button was pressed
 * @fires SongBarVersionEvent - The version button was pressed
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
    sheetOtherOrder: { attribute: false },
    structure: { attribute: false },
    hasForm: { attribute: false },
    hasVersions: { attribute: false },
    leader: { attribute: false },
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
  /** Why it is unavailable: it has one, and the setlist's structure is in another order (else the song has none) */
  declare sheetOtherOrder: boolean
  /** The song's structure in the setlist, as runs of its sections; none where a leader has not set one */
  declare structure: Run[] | null
  /** The song has structures to start from (a form): the structure button is offered */
  declare hasForm: boolean
  /** The song has another version, and which one the setlist plays is the person's to set: the version button is offered */
  declare hasVersions: boolean
  /** The person controls the setlist: its structure is theirs to set */
  declare leader: boolean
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
    this.sheetOtherOrder = false
    this.structure = null
    this.hasForm = false
    this.hasVersions = false
    this.leader = false
    this.capo = false
    this.pitch = false
    this.pads = false
    this.padSets = []
    this.padSetId = undefined
  }

  static override styles = css`
    :host {
      display: block;
      background: var(--header-bg, #2c3e50);
      color: var(--header-text, #ecf0f1);
      font-size: var(--font-ui-small);
    }
    /* (only in edit mode, and on a song) */
    :host([hidden]),
    :host(:not([edit-mode])) {
      display: none;
    }
    .bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.4rem;
      padding: 0.1rem 0.75rem 0.45rem;
    }
    .group {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.4rem;
      min-width: 0;
    }
    .mine {
      margin-left: auto;
      justify-content: flex-end;
    }
    /* A box as the header's "Key: G" is in edit mode */
    .box {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.35rem;
      min-width: 2.4rem;
      min-height: 2.1rem;
      max-width: 100%;
      padding: 0.2rem 0.45rem;
      border: 2px solid color-mix(in srgb, currentColor 30%, transparent);
      border-radius: 6px;
      background: color-mix(in srgb, currentColor 20%, transparent);
      color: inherit;
      font: inherit;
      white-space: nowrap;
      cursor: pointer;
    }
    .box:hover {
      background: color-mix(in srgb, currentColor 30%, transparent);
      border-color: color-mix(in srgb, currentColor 50%, transparent);
    }
    .box:focus-visible {
      outline: none;
      border-color: var(--header-text, #fff);
    }
    /* (a structure set: the box says so) */
    .box.set {
      border-color: var(--header-text, #fff);
      background: color-mix(in srgb, currentColor 32%, transparent);
    }
    app-icon {
      flex: none;
    }
    .words {
      display: none;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    @media (min-width: 48rem) {
      .words {
        display: inline;
      }
      .box {
        padding: 0.2rem 0.6rem;
      }
    }
    .slots {
      display: none;
    }
    /* A list, in the drop-downs' style, in the top layer (the header cannot cut it off) */
    [popover] {
      position: fixed;
      inset: auto;
      margin: 0;
      min-width: 10rem;
      max-width: min(20rem, calc(100vw - 1rem));
      max-height: 70dvh;
      overflow-y: auto;
      padding: 0.35rem;
      border: 2px solid color-mix(in srgb, currentColor 30%, transparent);
      border-radius: 8px;
      background: var(--header-bg, #2c3e50);
      color: var(--header-text, #fff);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
      font-size: var(--font-ui-small);
    }
    .heading {
      padding: 0.25rem 0.6rem 0.4rem;
      opacity: 0.7;
      font-size: 0.85em;
    }
    [popover] button {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      width: 100%;
      padding: 0.45rem 0.6rem;
      border: 0;
      border-radius: 6px;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    [popover] button:hover,
    [popover] button:focus-visible {
      background: color-mix(in srgb, currentColor 15%, transparent);
      outline: none;
    }
    [popover] button:disabled {
      opacity: 0.5;
      cursor: default;
    }
    [popover] button[aria-selected='true'] {
      background: color-mix(in srgb, currentColor 25%, transparent);
    }
    .option {
      display: inline-flex;
      align-items: center;
      gap: 0.6rem;
      min-width: 0;
    }
    /* (the icons in a column of their own, so the names line up) */
    .slot {
      display: inline-flex;
      width: 2rem;
      flex: none;
    }
    .hint {
      opacity: 0.7;
    }
  `

  /** A selector slotted in (capo, pitch), whose choices the bar offers */
  _picker(name: 'capo' | 'pitch'): Picker | null {
    const slot = this.shadowRoot?.querySelector<HTMLSlotElement>(`slot[name="${name}"]`)
    return (slot?.assignedElements()[0] as Picker | undefined) ?? null
  }

  _pickerMenu(name: 'capo' | 'pitch', heading: string): Menu | null {
    const picker = this._picker(name)
    if (!picker) return null
    return {
      id: name,
      heading,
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

  _noSheet(): string {
    return this.sheetOtherOrder ? t('leadsheet-other-order') : t('leadsheet-none')
  }

  _menus(): Menu[] {
    const menus: Menu[] = [
      {
        id: 'show',
        heading: t('song-bar-show-heading'),
        current: this.display,
        options: (Object.keys(SHOW) as SongDisplay[]).map(value => ({
          value,
          label: SHOW[value].name(),
          icon: SHOW[value].icon,
          // (a song with no lead sheet, or sung in another order than its, cannot be shown as one)
          disabled: value === 'sheet' && this.sheetUnavailable,
          hint: value === 'sheet' && this.sheetUnavailable ? this._noSheet() : '',
        })),
        choose: value => this.dispatchEvent(new SongDisplayChangeEvent(value as SongDisplay)),
      },
    ]
    const capo = this.capo ? this._pickerMenu('capo', t('selector-capo')) : null
    if (capo) menus.push(capo)
    const pitch = this.pitch ? this._pickerMenu('pitch', t('selector-instrument')) : null
    if (pitch) menus.push(pitch)
    if (this.pads) {
      menus.push({
        id: 'pads',
        heading: t('song-bar-pads-heading'),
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

  /** Open a list under the box that opens it, kept on the screen */
  _open(event: Event, id: string): void {
    // (each box's list is drawn with it)
    const pop = this.shadowRoot?.getElementById(`menu-${id}`) as HTMLElement
    const at = (event.currentTarget as HTMLElement).getBoundingClientRect()
    pop.showPopover()
    pop.style.top = `${at.bottom + 4}px`
    pop.style.left = `${Math.max(8, Math.min(at.left, innerWidth - pop.offsetWidth - 8))}px`
    pop.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus()
  }

  /**
   * A key in an open list is the list's, and goes no further (the page takes Esc to leave edit mode, and the arrows to move
   * through the setlist): Esc closes it, up and down move between its choices
   */
  _listKey(event: KeyboardEvent): void {
    if (!['Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.stopPropagation()
    event.preventDefault()
    const list = event.currentTarget as HTMLElement
    if (event.key === 'Escape') {
      list.hidePopover()
      return
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    const choices = [...list.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)')]
    const at = choices.indexOf(this.shadowRoot?.activeElement as HTMLButtonElement)
    const next =
      event.key === 'ArrowDown' ? Math.min(at + 1, choices.length - 1) : Math.max(at - 1, 0)
    choices[next]?.focus()
  }

  _choose(menu: Menu, value: string): void {
    ;(this.shadowRoot?.getElementById(`menu-${menu.id}`) as HTMLElement | null)?.hidePopover()
    if (value !== menu.current) menu.choose(value)
  }

  /** The box of a list: its icon, and what is chosen (the capo's and pitch's on it always, the rest's beside it where there is room) */
  _renderBox(menu: Menu) {
    const chosen = menu.options.find(option => option.value === menu.current)
    const said = chosen?.label ?? (menu.id === 'show' ? t('song-bar-show-mixed') : menu.current)
    const label = {
      show: () => t('song-bar-show', { value: said }),
      capo: () => t('song-bar-capo', { value: said }),
      pitch: () => t('song-bar-pitch', { value: said }),
      pads: () => t('song-bar-pads', { value: said }),
    }[menu.id as 'show' | 'capo' | 'pitch' | 'pads']()
    const icon: IconName =
      menu.id === 'show'
        ? SHOW[this.display || 'both'].icon
        : menu.id === 'pads'
          ? 'music'
          : (menu.id as 'capo' | 'pitch')
    const value =
      menu.id === 'capo' || menu.id === 'pitch'
        ? html`<span>${String((this._picker(menu.id as 'capo' | 'pitch') as Picker).shown())}</span>`
        : html`<span class="words">${said}</span>`
    return html`<button
      class="box"
      data-menu=${menu.id}
      aria-haspopup="listbox"
      aria-label=${label}
      title=${label}
      @click=${(event: Event) => this._open(event, menu.id)}
    ><app-icon name=${icon} size="20"></app-icon>${value}</button>`
  }

  _renderList(menu: Menu) {
    const icons = menu.options.some(option => option.icon)
    return html`<div
      popover
      id="menu-${menu.id}"
      role="listbox"
      aria-label=${menu.heading}
      @keydown=${(event: KeyboardEvent) => this._listKey(event)}
    >
      <div class="heading">${menu.heading}</div>
      ${menu.options.map(
        option => html`<button
          role="option"
          aria-selected=${option.value === menu.current ? 'true' : 'false'}
          ?disabled=${option.disabled}
          @click=${() => this._choose(menu, option.value)}
        >
          <span class="option">
            ${icons ? html`<span class="slot">${option.icon ? html`<app-icon name=${option.icon} size="20"></app-icon>` : nothing}</span>` : nothing}
            <span>${option.label}</span>
          </span>
          ${option.hint ? html`<span class="hint">${option.hint}</span>` : nothing}
        </button>`
      )}
    </div>`
  }

  override render() {
    const menus = this._menus()
    const structure = this.structure
    const said = structure ? summaryOf(structure) : ''
    return html`
      <div class="bar" role="toolbar" aria-label=${t('song-bar-label')}>
        <div class="group">
          ${
            this.leader && this.hasForm
              ? html`<button
                class="box ${structure ? 'set' : ''}"
                data-menu="structure"
                aria-label=${structure ? t('song-structure-label', { summary: said }) : t('song-structure')}
                title=${structure ? t('song-structure-label', { summary: said }) : t('song-structure')}
                @click=${() => this.dispatchEvent(new SongBarStructureEvent())}
              ><app-icon name="structure" size="20"></app-icon><span class="words">${structure ? shortSummaryOf(structure) : t('song-bar-structure')}</span></button>`
              : nothing
          }
          ${
            this.hasVersions
              ? html`<button
                class="box"
                data-menu="version"
                aria-label=${t('song-bar-version-label')}
                title=${t('song-bar-version-label')}
                @click=${() => this.dispatchEvent(new SongBarVersionEvent())}
              ><app-icon name="versions" size="20"></app-icon><span class="words">${t('song-bar-version')}</span></button>`
              : nothing
          }
          <button
            class="box"
            data-menu="annotation"
            aria-label=${t('song-bar-annotation-label')}
            title=${t('song-bar-annotation-label')}
            @click=${(event: Event) =>
              this.dispatchEvent(
                new AnnotationRequestEvent(
                  { songIndex: this.songIndex, sectionIndex: 0 },
                  { place: 'song' },
                  event.currentTarget as HTMLElement
                )
              )}
          ><app-icon name="annotation-add" size="20"></app-icon><span class="words">${t('song-bar-annotation')}</span></button>
        </div>
        <div class="group mine">${menus.map(menu => this._renderBox(menu))}</div>
      </div>
      <div class="slots" @option-picker:value=${() => this.requestUpdate()}>
        <slot name="capo" @slotchange=${() => this.requestUpdate()}></slot>
        <slot name="pitch" @slotchange=${() => this.requestUpdate()}></slot>
      </div>
      ${menus.map(menu => this._renderList(menu))}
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
  }
}
