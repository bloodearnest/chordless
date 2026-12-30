import { css, html, LitElement, nothing } from 'lit'
import { normalizePitch, type PitchId, pitchShort } from '../js/chart/instrument-pitch.ts'
import { normalizeTuning, TUNINGS, type Tuning, tuningLabel } from '../js/chart/tuning.ts'
import { t } from '../js/text.ts'
import type { BarMenuChooseEvent } from './bar-menu.ts'
import './bar-menu.ts'
import { pitchChoices } from './pitch-selector.ts'
import { barStyles } from './shared-styles.ts'

/** A tuning was chosen for the setlist (null: the device's again) */
export class SetlistBarTuningEvent extends Event {
  static readonly type = 'setlist-bar:tuning'
  readonly tuning: Tuning | null
  constructor(tuning: Tuning | null) {
    super(SetlistBarTuningEvent.type, { bubbles: true, composed: true })
    this.tuning = tuning
  }
}

/** An instrument pitch was chosen for the setlist (null: the device's again) */
export class SetlistBarPitchEvent extends Event {
  static readonly type = 'setlist-bar:pitch'
  readonly pitch: PitchId | null
  constructor(pitch: PitchId | null) {
    super(SetlistBarPitchEvent.type, { bubbles: true, composed: true })
    this.pitch = pitch
  }
}

/**
 * The bar under the header of a setlist's overview, in edit mode: how the person plays this setlist (docs/PERSONAL_LAYER.md, "How I
 * play it"), as the song's bar (<song-bar>) has it for a song. The guitar's tuning and the instrument's pitch, each there only where
 * its controls are turned on; with neither there is no bar.
 *
 * Usage:
 *   <setlist-bar slot="bar" ?edit-mode=${…}></setlist-bar>
 *
 * @fires SetlistBarTuningEvent - A tuning was chosen
 * @fires SetlistBarPitchEvent - An instrument pitch was chosen
 */
export class SetlistBar extends LitElement {
  static override properties = {
    editMode: { type: Boolean, attribute: 'edit-mode', reflect: true },
    showTuning: { attribute: false },
    tuning: { attribute: false },
    deviceTuning: { attribute: false },
    showPitch: { attribute: false },
    pitch: { attribute: false },
    devicePitch: { attribute: false },
    team: { attribute: false },
  }

  declare editMode: boolean
  /** The capo and tuning controls are on */
  declare showTuning: boolean
  /** The setlist's own tuning, or null for the device's */
  declare tuning: Tuning | null
  declare deviceTuning: Tuning
  /** The instrument pitch controls are on */
  declare showPitch: boolean
  /** The setlist's own instrument pitch, or null for the device's */
  declare pitch: PitchId | null
  declare devicePitch: PitchId
  /** Other people have the setlist too: the lists say that a choice is the person's own */
  declare team: boolean

  constructor() {
    super()
    this.editMode = false
    this.showTuning = false
    this.tuning = null
    this.deviceTuning = 0
    this.showPitch = false
    this.pitch = null
    this.devicePitch = 'concert'
    this.team = false
  }

  static override styles = [
    barStyles,
    css`
      :host(:not([edit-mode])) {
        display: none;
      }
    `,
  ]

  _renderTuning() {
    const said = tuningLabel(this.tuning ?? this.deviceTuning)
    return html`<bar-menu
      data-menu="tuning"
      icon="tuning-fork"
      .label=${t('setlist-bar-tuning', { value: said })}
      .value=${said}
      .heading=${t('selector-tuning')}
      .justYou=${this.team}
      .current=${this.tuning === null ? '' : String(this.tuning)}
      .options=${[
        { value: '', label: t('selector-same-as-device'), hint: tuningLabel(this.deviceTuning) },
        ...TUNINGS.map(each => ({ value: String(each.semitones), label: each.label })),
      ]}
      @bar-menu:choose=${({ value }: BarMenuChooseEvent) =>
        this.dispatchEvent(new SetlistBarTuningEvent(value ? normalizeTuning(value) : null))}
    ></bar-menu>`
  }

  _renderPitch() {
    const said = pitchShort(this.pitch ?? this.devicePitch)
    return html`<bar-menu
      data-menu="pitch"
      icon="pitch"
      .label=${t('song-bar-pitch', { value: said })}
      .value=${said}
      .heading=${t('selector-instrument')}
      .justYou=${this.team}
      .current=${this.pitch ?? ''}
      .options=${pitchChoices(this.devicePitch, t('selector-follows-device'))}
      @bar-menu:choose=${({ value }: BarMenuChooseEvent) =>
        this.dispatchEvent(new SetlistBarPitchEvent(value ? normalizePitch(value) : null))}
    ></bar-menu>`
  }

  override render() {
    if (!this.showTuning && !this.showPitch) return nothing
    return html`<div class="bar" role="toolbar" aria-label=${t('setlist-bar-label')}>
      <div class="group mine">
        ${this.showTuning ? this._renderTuning() : nothing}
        ${this.showPitch ? this._renderPitch() : nothing}
      </div>
    </div>`
  }
}

customElements.define('setlist-bar', SetlistBar)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-bar': SetlistBar
  }
  interface GlobalEventHandlersEventMap {
    [SetlistBarTuningEvent.type]: SetlistBarTuningEvent
    [SetlistBarPitchEvent.type]: SetlistBarPitchEvent
  }
}
