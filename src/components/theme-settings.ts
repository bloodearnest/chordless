import { css, html, LitElement, nothing } from 'lit'
import {
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
  type ThemeObserver,
  themeManager,
} from '../js/settings/theme-manager.ts'
import { t } from '../js/text.ts'
import { renderSetting } from './setting-row.ts'
import { settingStyles } from './shared-styles.ts'

/**
 * ThemeSettings Component
 *
 * Provides UI controls for theme customization
 *
 * Events:
 */
export class ThemeSettings extends LitElement {
  static override properties = {
    _currentTheme: { state: true },
    _fontScale: { state: true },
  }

  declare _currentTheme: string
  declare _fontScale: number

  _themeObserver: ThemeObserver

  static override styles = [
    settingStyles,
    css`
    :host {
      display: block;
    }

    /* The three side by side: they are short words, and wrap only at the largest text on the narrowest phone */
    .theme-buttons {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }

    .theme-button {
      flex: 1 1 4.5em;
      min-height: 2.75rem;
      padding: 0.5rem;
      border: 2px solid var(--tint-border);
      border-radius: 6px;
      background: var(--tint-subtle);
      color: inherit;
      font: inherit;
      font-size: var(--font-ui);
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.5rem;
    }

    .theme-button:hover {
      background: var(--tint-strong);
    }

    .theme-button.active {
      background: var(--color-primary, #2477ad);
      border-color: var(--color-primary, #2477ad);
      color: var(--button-text, white);
      box-shadow: 0 2px 8px rgba(52, 152, 219, 0.3);
    }

    .theme-button.active:hover {
      background: var(--button-hover, #1f6a9a);
      border-color: var(--button-hover, #1f6a9a);
    }

    .font-scale-controls {
      display: flex;
      align-items: center;
      gap: 1rem;
    }

    .scale-slider {
      flex: 1;
      height: 6px;
      background: var(--tint-border);
      border-radius: 3px;
      outline: none;
      -webkit-appearance: none;
      appearance: none;
    }

    .scale-slider::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 20px;
      height: 20px;
      background: var(--color-primary, #2477ad);
      border-radius: 50%;
      cursor: pointer;
      box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
    }

    .scale-slider::-moz-range-thumb {
      width: 20px;
      height: 20px;
      background: var(--color-primary, #2477ad);
      border-radius: 50%;
      cursor: pointer;
      border: none;
      box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
    }

    .scale-value {
      min-width: 60px;
      text-align: center;
      font-weight: 600;
      font-size: var(--font-ui);
      padding: 0.25rem 0.5rem;
      background: var(--tint);
      border-radius: 4px;
    }

    .preset-buttons {
      display: grid;
      /* Four across on a phone, two lines each; as many as there is room for at the largest text */
      grid-template-columns: repeat(auto-fit, minmax(3.9em, 1fr));
      gap: 0.5rem;
      margin-top: 0.5rem;
    }

    .preset-button {
      min-width: 0;
      min-height: 2.75rem;
      padding: 0.25rem 0;
      border: 1px solid var(--tint-border);
      border-radius: 4px;
      background: var(--tint-subtle);
      color: inherit;
      font: inherit;
      cursor: pointer;
      transition: all 0.2s;
    }

    .preset-button:hover {
      background: var(--tint-strong);
    }
  `,
  ]

  constructor() {
    super()
    this._currentTheme = themeManager.getCurrentTheme()
    this._fontScale = parseFloat(themeManager.getVariable('font-scale')) || 1.0

    // Bind theme observer
    this._themeObserver = this._handleThemeChange.bind(this)
  }

  override connectedCallback() {
    super.connectedCallback()
    themeManager.addObserver(this._themeObserver)
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    themeManager.removeObserver(this._themeObserver)
  }

  _handleThemeChange(theme: string): void {
    this._currentTheme = theme
    this._fontScale = parseFloat(themeManager.getVariable('font-scale')) || 1.0
  }

  _setTheme(theme: string): void {
    themeManager.setTheme(theme)
  }

  _handleFontScaleChange(e: Event): void {
    const scale = parseFloat((e.target as HTMLInputElement).value)
    this._fontScale = scale
    themeManager.setFontScale(scale)

    // Save to localStorage
    try {
      localStorage.setItem('font-scale', scale.toString())
    } catch (err) {
      console.warn('[ThemeSettings] Failed to save font scale:', err)
    }
  }

  _setPresetScale(scale: number): void {
    this._fontScale = scale
    themeManager.setFontScale(scale)

    try {
      localStorage.setItem('font-scale', scale.toString())
    } catch (err) {
      console.warn('[ThemeSettings] Failed to save font scale:', err)
    }
  }

  override render() {
    const systemPreference = themeManager.detectSystemPreference()
    const usingSystemMode = this._currentTheme === 'system'

    const themes = [
      ['system', t('theme-system'), t('theme-system-label'), t('theme-system-title')],
      ['light', t('theme-light'), t('theme-light-label'), nothing],
      ['dark', t('theme-dark'), t('theme-dark-label'), nothing],
    ] as const
    const presets = [
      [0.8, t('scale-small')],
      [1, t('scale-normal')],
      [1.25, t('scale-large')],
      [1.5, t('scale-largest')],
    ] as const

    return html`
      <div class="settings">
        ${renderSetting(
          {
            id: 'theme',
            label: t('theme-heading'),
            ...(usingSystemMode
              ? { description: t('theme-following', { current: systemPreference }) }
              : {}),
          },
          html`<div class="theme-buttons">
            ${themes.map(
              ([theme, words, label, title]) => html`<button
                type="button"
                class="theme-button ${this._currentTheme === theme ? 'active' : ''}"
                aria-label=${label}
                aria-pressed=${this._currentTheme === theme ? 'true' : 'false'}
                title=${title}
                @click=${() => this._setTheme(theme)}
              >
                ${words}
              </button>`
            )}
          </div>`,
          { wide: true, group: true }
        )}
        ${renderSetting(
          { id: 'font-scale', label: t('scale-heading'), description: t('scale-text') },
          html`<div class="font-scale-controls">
              <input
                type="range"
                id="font-scale"
                class="scale-slider"
                min=${MIN_FONT_SCALE}
                max=${MAX_FONT_SCALE}
                step="0.05"
                .value=${this._fontScale.toString()}
                @input=${this._handleFontScaleChange}
                aria-label=${t('scale-slider-label')}
                aria-describedby="font-scale-text"
              />
              <div class="scale-value">${Math.round(this._fontScale * 100)}%</div>
            </div>
            <div class="preset-buttons">
              ${presets.map(
                ([scale, words]) => html`<button
                  type="button"
                  class="preset-button"
                  @click=${() => this._setPresetScale(scale)}
                >
                  ${words}
                </button>`
              )}
            </div>`,
          { wide: true }
        )}
      </div>
    `
  }
}

customElements.define('theme-settings', ThemeSettings)

declare global {
  interface HTMLElementTagNameMap {
    'theme-settings': ThemeSettings
  }
}
