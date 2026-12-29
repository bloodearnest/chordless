import { css, html, LitElement, nothing } from 'lit'
import { PITCHES, type PitchId } from '../js/chart/instrument-pitch.ts'
import type { NashvilleMinor } from '../js/chart/transpose.ts'
import { TUNINGS, type Tuning } from '../js/chart/tuning.ts'
import type { IconName } from '../js/icons.ts'
import { WakeLockController, WakeLockStateEvent, wakeLock } from '../js/setlist/wake-lock.ts'
import {
  getCapoPreference,
  getKeepAwakeMinutes,
  getKeepAwakePreference,
  getLyricsOnlyPreference,
  getMusicianType,
  getNashvilleMinor,
  getNoteNames,
  getPitchControlsPreference,
  getPitchPreference,
  getRealBookPreference,
  getScrollToTopOnSwipe,
  getStructureViewer,
  getTuningPreference,
  getUseNashvilleNumbers,
  getUseUnicodeAccidentals,
  getWindowSetting,
  KEEP_AWAKE_LIMITS,
  KeepAwakeLimitEvent,
  KeepAwakePreferenceEvent,
  type MusicianType,
  setCapoPreference,
  setKeepAwakeMinutes,
  setKeepAwakePreference,
  setLyricsOnlyPreference,
  setMusicianType,
  setNashvilleMinor,
  setNoteNames,
  setPitchControlsPreference,
  setPitchPreference,
  setRealBookPreference,
  setScrollToTopOnSwipe,
  setStructureViewer,
  setTuningPreference,
  setUseNashvilleNumbers,
  setUseUnicodeAccidentals,
  setWindowSetting,
} from '../js/settings/preferences.ts'
import { PLAYS } from '../js/settings/what-do-you-play.ts'
import { t } from '../js/text.ts'
import './readability-settings.ts'
import './theme-settings.ts'
import { renderCheckboxSetting, renderSetting } from './setting-row.ts'
import {
  buttonStyles,
  fieldStyles,
  panelStyles,
  settingStyles,
  statusStyles,
} from './shared-styles.ts'
import { renderStatus } from './status-view.ts'

/**
 * AppPreferences Component
 *
 * Preferences interface for the application
 */
/** How the wake lock's state looks: the colour of its badge */
type WakeLockLook = 'good' | 'warn' | 'bad' | 'idle' | 'none'

/** The choices of how far ahead songs are drawn, with their messages */
const WINDOW_CHOICES = [
  ['auto', 'pref-window-auto'],
  [0, 'pref-window-small'],
  [1, 'pref-window-medium'],
  [2, 'pref-window-large'],
] as const

export class AppPreferences extends LitElement {
  static override properties = {
    useNashville: { type: Boolean, attribute: false },
    nashvilleMinor: { type: String, attribute: false },
    useUnicodeAccidentals: { type: Boolean, attribute: false },
    plainNames: { type: Boolean, attribute: false },
    realBook: { type: Boolean, attribute: false },
    structureViewer: { type: Boolean, attribute: false },
    musicianType: { type: String, attribute: false },
    capoEnabled: { type: Boolean, attribute: false },
    lyricsOnly: { type: Boolean, attribute: false },
    tuning: { type: Number, attribute: false },
    pitchControls: { type: Boolean, attribute: false },
    pitch: { attribute: false },
    scrollToTop: { type: Boolean, attribute: false },
    windowSetting: { attribute: false },
    keepAwake: { type: Boolean, attribute: false },
    keepAwakeMinutes: { type: Number, attribute: false },
  }

  declare useNashville: boolean
  declare nashvilleMinor: NashvilleMinor
  declare useUnicodeAccidentals: boolean
  /** Notes named plainly (F, not E♯ in F♯ major): docs/TRANSPOSING.md */
  declare plainNames: boolean
  declare realBook: boolean
  declare structureViewer: boolean
  declare musicianType: MusicianType
  declare capoEnabled: boolean
  declare lyricsOnly: boolean
  /** The device's default tuning for a guitar (docs/PERSONAL_LAYER.md) */
  declare tuning: Tuning
  /** Whether the instrument pitch controls are on, and the device's default pitch (docs/PERSONAL_LAYER.md) */
  declare pitchControls: boolean
  declare pitch: PitchId
  declare scrollToTop: boolean
  declare windowSetting: 'auto' | 0 | 1 | 2
  declare keepAwake: boolean
  declare keepAwakeMinutes: number

  static override styles = [
    panelStyles,
    buttonStyles,
    fieldStyles,
    settingStyles,
    statusStyles,
    css`
    :host {
      display: block;
    }

    .preferences-content {
      padding: 1rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    /* Smaller than the dialog's title, and bigger than the headings inside a panel */
    .panel {
      padding: 1rem;
    }

    .where-kept {
      margin: 0 1rem;
      font-size: var(--font-ui-small);
      line-height: 1.4;
      color: var(--text-secondary, #5f6b6d);
    }

    /* A phone: the panels use the width, not the margins around them */
    @media (max-width: 30rem) {
      .preferences-content {
        padding: 0.5rem;
        gap: 0.5rem;
      }

      .panel {
        padding: 0.75rem;
      }
    }

    .panel h3 {
      font-size: var(--font-ui);
      margin: 0 0 0.75rem;
    }

    .group + .group {
      margin-top: 0.5rem;
      padding-top: 0.75rem;
      border-top: 1px solid var(--tint-border);
    }

    .group h4 {
      font-size: var(--font-ui-small);
      font-weight: 600;
      margin: 0 0 0.25rem;
    }

    .group p {
      margin: 0 0 0.5rem;
    }

    /* Two components' rows, one list */
    readability-settings {
      border-top: 1px solid var(--tint-border);
    }

    /* What follows the choice of what is played */
    .radio-group + .settings {
      margin-top: 0.75rem;
      border-top: 1px solid var(--tint-border);
    }

    .radio-group {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }

    .radio-option {
      box-sizing: border-box;
      display: flex;
      align-items: flex-start;
      gap: 0.75rem;
      min-height: 2.75rem;
      padding: 0.25rem 0;
      line-height: 1.35;
      cursor: pointer;
    }

    .radio-option input[type='radio'] {
      width: 1.25rem;
      height: 1.25rem;
      margin-top: 0;
      accent-color: var(--button-bg, #2477ad);
      cursor: pointer;
      flex-shrink: 0;
    }

    .radio-option-content {
      display: flex;
      flex-direction: column;
      gap: 0.1rem;
    }

    .radio-option-label {
      font-weight: 600;
      font-size: var(--font-ui-small);
    }

    .radio-option-description {
      font-size: var(--font-ui-small);
      opacity: 0.75;
    }

  `,
  ]

  constructor() {
    super()
    this.useNashville = getUseNashvilleNumbers()
    this.nashvilleMinor = getNashvilleMinor()
    this.useUnicodeAccidentals = getUseUnicodeAccidentals()
    this.plainNames = getNoteNames() === 'plain'
    this.realBook = getRealBookPreference()
    this.structureViewer = getStructureViewer()
    this.musicianType = getMusicianType()
    this.capoEnabled = getCapoPreference()
    this.lyricsOnly = getLyricsOnlyPreference()
    this.tuning = getTuningPreference()
    this.pitchControls = getPitchControlsPreference()
    this.pitch = getPitchPreference()
    this.scrollToTop = getScrollToTopOnSwipe()
    this.windowSetting = getWindowSetting()
    this.keepAwake = getKeepAwakePreference()
    this.keepAwakeMinutes = getKeepAwakeMinutes()
  }

  override connectedCallback() {
    super.connectedCallback()
    window.addEventListener(WakeLockStateEvent.type, this._onWakeLockState)
    // The menu's modal outlives each visit, and the setting can change elsewhere meanwhile
    window.addEventListener(KeepAwakePreferenceEvent.type, this._onKeepAwakeChanged)
    window.addEventListener(KeepAwakeLimitEvent.type, this._onKeepAwakeLimitChanged)
    this.keepAwake = getKeepAwakePreference()
    this.keepAwakeMinutes = getKeepAwakeMinutes()
  }

  override disconnectedCallback() {
    window.removeEventListener(WakeLockStateEvent.type, this._onWakeLockState)
    window.removeEventListener(KeepAwakePreferenceEvent.type, this._onKeepAwakeChanged)
    window.removeEventListener(KeepAwakeLimitEvent.type, this._onKeepAwakeLimitChanged)
    super.disconnectedCallback()
  }

  _onWakeLockState = (): void => this.requestUpdate()

  _onKeepAwakeChanged = (event: KeepAwakePreferenceEvent): void => {
    this.keepAwake = event.enabled
  }

  _onKeepAwakeLimitChanged = (event: KeepAwakeLimitEvent): void => {
    this.keepAwakeMinutes = event.minutes
  }

  /** A limit in words: "15 minutes", "1 hour", "2 hours" */
  _limitLabel(minutes: number): string {
    if (minutes === 0) return t('pref-limit-none')
    if (minutes < 60) return t('pref-limit-minutes', { count: minutes })
    return t('pref-limit-hours', { count: minutes / 60 })
  }

  /** What the wake lock is doing, to show: a look (see data-state), an icon, a word, and why */
  _wakeLockDisplay(): { look: WakeLockLook; icon: IconName; label: string; detail: string } {
    const refused = () => ({
      look: 'bad' as const,
      icon: 'warning' as const,
      label: t('wake-refused'),
      detail: t('wake-refused-detail'),
    })
    switch (wakeLock.state) {
      case 'unsupported':
        return {
          look: 'none',
          icon: 'ban',
          label: t('wake-unsupported'),
          detail: t('wake-unsupported-detail'),
        }
      case 'off':
        return {
          look: 'none',
          icon: 'moon',
          label: t('wake-off'),
          detail: t('wake-off-detail'),
        }
      case 'active':
        return {
          look: 'good',
          icon: 'sun',
          label: t('wake-awake'),
          detail: t(
            this.keepAwakeMinutes === 0 || wakeLock.onMains
              ? 'wake-awake-detail'
              : 'wake-awake-limit',
            { limit: this._limitLabel(this.keepAwakeMinutes) }
          ),
        }
      case 'released':
        return {
          look: 'warn',
          icon: 'moon',
          label: t('wake-released'),
          detail: t('wake-released-detail'),
        }
      case 'expired':
        return {
          look: 'warn',
          icon: 'clock',
          label: t('wake-expired'),
          detail: t('wake-expired-detail', { limit: this._limitLabel(this.keepAwakeMinutes) }),
        }
      case 'failed':
        return refused()
      default: {
        return {
          look: 'idle',
          icon: 'sun',
          label: t('wake-ready'),
          detail: t('wake-ready-detail'),
        }
      }
    }
  }

  /** Whether the device is on mains power, and so whether the idle limit applies */
  _powerStatus(): string {
    switch (wakeLock.onMains) {
      case true:
        return t('wake-power-mains')
      case false:
        return t('wake-power-battery')
      default:
        return t('wake-power-unknown')
    }
  }

  _renderWakeLockAction() {
    const action = this._wakeLockAction()
    return action
      ? html`<button class="btn" type="button" @click=${action.run}>${action.label}</button>`
      : ''
  }

  /** How the wake lock is, when there is more to say than the checkbox does: on and waiting for a setlist, or off, is what it says */
  _renderWakeLockStatus() {
    const { look, icon, label, detail } = this._wakeLockDisplay()
    if (look === 'idle' || wakeLock.state === 'off') return nothing
    return renderStatus(
      { look, icon, label, detail },
      { id: 'wake-lock-status', state: wakeLock.state }
    )
  }

  /** What the button does: ask again after a drop or a refusal */
  _wakeLockAction(): { label: string; run: () => void } | null {
    if (!WakeLockController.supported) return null
    if (['released', 'failed', 'expired'].includes(wakeLock.state)) {
      return { label: t('wake-ask-again'), run: () => void wakeLock.requestAgain() }
    }
    return null
  }

  /** The rows under "What do you play?": Custom's own switches, and the pitch or tuning of what is played */
  _renderPlaySettings() {
    const custom = this.musicianType === 'custom'
    if (!custom && !this.pitchControls && !this.capoEnabled) return nothing
    return html`
      <div class="settings">
        ${
          custom
            ? html`
              ${renderCheckboxSetting(
                { id: 'toggle-lyrics-only', label: t('pref-lyrics-only') },
                this.lyricsOnly,
                on => {
                  this.lyricsOnly = on
                  setLyricsOnlyPreference(on)
                }
              )}
              ${renderCheckboxSetting(
                { id: 'toggle-capo', label: t('pref-show-capo') },
                this.capoEnabled,
                on => {
                  this.capoEnabled = on
                  setCapoPreference(on)
                }
              )}
              ${renderCheckboxSetting(
                { id: 'toggle-pitch', label: t('pref-show-pitch') },
                this.pitchControls,
                on => {
                  this.pitchControls = on
                  setPitchControlsPreference(on)
                }
              )}
            `
            : nothing
        }
        ${
          this.pitchControls
            ? renderSetting(
                { id: 'pitch', label: t('pref-my-instrument'), description: t('pref-pitch-text') },
                html`<select id="pitch" name="pitch" class="field" aria-describedby="pitch-text" @change=${this._onPitchChange}>
                  ${PITCHES.map(
                    option => html`<option value=${option.id} ?selected=${option.id === this.pitch}>
                      ${option.label}
                    </option>`
                  )}
                </select>`
              )
            : nothing
        }
        ${
          this.capoEnabled
            ? renderSetting(
                { id: 'tuning', label: t('pref-my-tuning'), description: t('pref-tuning-text') },
                html`<select id="tuning" name="tuning" class="field" aria-describedby="tuning-text" @change=${this._onTuningChange}>
                  ${TUNINGS.map(
                    option => html`<option
                      value=${option.semitones}
                      ?selected=${option.semitones === this.tuning}
                    >
                      ${option.label}
                    </option>`
                  )}
                </select>`
              )
            : nothing
        }
      </div>
    `
  }

  _renderChordSettings() {
    return html`
      <div class="settings">
        ${renderCheckboxSetting(
          {
            id: 'toggle-use-nashville',
            label: t('pref-nashville'),
            description: t('pref-nashville-text'),
          },
          this.useNashville,
          on => {
            this.useNashville = on
            setUseNashvilleNumbers(on)
          }
        )}
        ${renderSetting(
          { id: 'nashville-minor', label: t('pref-nashville-minor') },
          html`<select id="nashville-minor" name="nashville-minor" class="field" @change=${this._onNashvilleMinorChange}>
            <option value="relative-major" ?selected=${this.nashvilleMinor === 'relative-major'}>
              ${t('pref-nashville-minor-relative')}
            </option>
            <option value="tonic" ?selected=${this.nashvilleMinor === 'tonic'}>
              ${t('pref-nashville-minor-tonic')}
            </option>
          </select>`
        )}
        ${renderCheckboxSetting(
          { id: 'toggle-unicode-accidentals', label: t('pref-unicode') },
          this.useUnicodeAccidentals,
          on => {
            this.useUnicodeAccidentals = on
            setUseUnicodeAccidentals(on)
          }
        )}
        ${renderCheckboxSetting(
          {
            id: 'toggle-plain-names',
            label: t('pref-plain-names'),
            description: t('pref-plain-names-text'),
          },
          this.plainNames,
          on => {
            this.plainNames = on
            setNoteNames(on ? 'plain' : 'scale')
          }
        )}
        ${renderCheckboxSetting(
          {
            id: 'toggle-real-book',
            label: t('pref-real-book'),
            description: t('pref-real-book-text'),
          },
          this.realBook,
          on => {
            this.realBook = on
            setRealBookPreference(on)
          }
        )}
      </div>
    `
  }

  _renderMovingSettings() {
    return html`
      <div class="settings">
        ${renderCheckboxSetting(
          {
            id: 'toggle-scroll-to-top',
            label: t('pref-scroll-top'),
            description: t('pref-scroll-top-text'),
          },
          this.scrollToTop,
          on => {
            this.scrollToTop = on
            setScrollToTopOnSwipe(on)
          }
        )}
        ${renderSetting(
          {
            id: 'window-setting',
            label: t('pref-window-label'),
            description: t('pref-window-text'),
          },
          html`<select id="window-setting" name="window-setting" class="field" aria-describedby="window-setting-text" @change=${this._onWindowChange}>
            ${WINDOW_CHOICES.map(
              ([
                value,
                message,
              ]) => html`<option value=${value} ?selected=${value === this.windowSetting}>
                ${t(message)}
              </option>`
            )}
          </select>`
        )}
      </div>
    `
  }

  _renderStructureSettings() {
    return html`
      <div class="settings">
        ${renderCheckboxSetting(
          {
            id: 'toggle-structure-viewer',
            label: t('pref-structure-viewer'),
            description: t('pref-structure-viewer-text'),
          },
          this.structureViewer,
          on => {
            this.structureViewer = on
            setStructureViewer(on)
          }
        )}
      </div>
    `
  }

  _renderScreenSettings() {
    const unsupported = !WakeLockController.supported
    const noLimit = !this.keepAwake || unsupported
    return html`
      <div class="settings">
        ${renderCheckboxSetting(
          {
            id: 'toggle-keep-awake',
            label: t('pref-keep-awake'),
            description: t('pref-screen-text'),
            disabled: unsupported,
          },
          this.keepAwake,
          on => {
            this.keepAwake = on
            setKeepAwakePreference(on)
          }
        )}
        ${this._renderWakeLockStatus()} ${this._renderWakeLockAction()}
        ${renderSetting(
          {
            id: 'keep-awake-limit',
            label: t('pref-battery-limit'),
            description: html`<span id="wake-power" data-mains=${String(wakeLock.onMains)}
              >${this._powerStatus()}</span
            >`,
            indent: true,
            disabled: noLimit,
          },
          html`<select
            id="keep-awake-limit"
            name="keep-awake-limit"
            class="field"
            aria-describedby="keep-awake-limit-text"
            ?disabled=${noLimit}
            @change=${this._onKeepAwakeLimitChange}
          >
            ${KEEP_AWAKE_LIMITS.map(
              minutes => html`<option value=${minutes} ?selected=${minutes === this.keepAwakeMinutes}>
                ${minutes === 0 ? t('pref-no-limit') : this._limitLabel(minutes)}
              </option>`
            )}
          </select>`
        )}
      </div>
    `
  }

  override render() {
    return html`
      <div class="preferences-content">
        <div class="panel">
          <h3>${t('pref-accessibility-heading')}</h3>
          <theme-settings></theme-settings>
          <readability-settings></readability-settings>
        </div>

        <div class="panel">
          <h3>${t('pref-behaviour-heading')}</h3>

          <section class="group">
            <h4 id="play-heading">${t('pref-play-heading')}</h4>
            <div
              class="radio-group"
              role="radiogroup"
              aria-labelledby="play-heading"
            >
              ${PLAYS.map(
                option => html`
                  <label class="radio-option">
                    <input
                      type="radio"
                      name="musician-type"
                      value=${option.type}
                      ?checked=${this.musicianType === option.type}
                      @change=${this._onMusicianTypeChange}
                    />
                    <div class="radio-option-content">
                      <span class="radio-option-label">${option.label}</span>
                      <span class="radio-option-description">${option.description}</span>
                    </div>
                  </label>
                `
              )}
            </div>
            ${this._renderPlaySettings()}
          </section>

          <section class="group">
            <h4>${t('pref-chords-heading')}</h4>
            ${this._renderChordSettings()}
          </section>

          <section class="group">
            <h4>${t('pref-moving-heading')}</h4>
            ${this._renderMovingSettings()}
          </section>

          <section class="group">
            <h4>${t('pref-structure-heading')}</h4>
            ${this._renderStructureSettings()}
          </section>

          <section class="group">
            <h4>${t('pref-screen-heading')}</h4>
            ${this._renderScreenSettings()}
          </section>
        </div>

        <p class="where-kept">${t('pref-where-kept')}</p>
      </div>
    `
  }

  _onMusicianTypeChange(event: Event): void {
    const value = (event.currentTarget as HTMLInputElement).value as MusicianType
    setMusicianType(value)
    // (the type is what the switches now make, and they are what the type was chosen to set)
    this.musicianType = getMusicianType()
    this.lyricsOnly = getLyricsOnlyPreference()
    this.capoEnabled = getCapoPreference()
    this.pitchControls = getPitchControlsPreference()
  }

  _onPitchChange(event: Event): void {
    this.pitch = (event.currentTarget as HTMLSelectElement).value as PitchId
    setPitchPreference(this.pitch)
  }

  _onTuningChange(event: Event): void {
    this.tuning = Number((event.currentTarget as HTMLSelectElement).value) as Tuning
    setTuningPreference(this.tuning)
  }

  _onNashvilleMinorChange(event: Event): void {
    const value =
      (event.currentTarget as HTMLSelectElement).value === 'tonic' ? 'tonic' : 'relative-major'
    this.nashvilleMinor = value
    setNashvilleMinor(value)
  }

  _onKeepAwakeLimitChange(event: Event): void {
    const minutes = Number((event.currentTarget as HTMLSelectElement).value)
    this.keepAwakeMinutes = minutes
    setKeepAwakeMinutes(minutes)
  }

  _onWindowChange(event: Event): void {
    const stored = (event.currentTarget as HTMLSelectElement).value
    const value = stored === 'auto' ? 'auto' : (Number(stored) as 0 | 1 | 2)
    this.windowSetting = value
    setWindowSetting(value)
  }
}

customElements.define('app-preferences', AppPreferences)

declare global {
  interface HTMLElementTagNameMap {
    'app-preferences': AppPreferences
  }
}
