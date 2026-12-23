import { html, nothing } from 'lit'

/** What a setting's row says, and how it stands to the rows around it */
export interface SettingText {
  /** The id of its control: the label is for it, and its description is `${id}-text` */
  id: string
  label: string
  /** What it does, in a sentence, where the label does not say */
  description?: unknown
  /** It belongs to the setting above it, so it is set in */
  indent?: boolean
  /** Nothing to choose now (what it belongs to is off): greyed. The control itself has to be disabled too */
  disabled?: boolean
}

const classes = ({ indent, disabled }: SettingText, more = '') =>
  ['setting', more, indent ? 'indent' : '', disabled ? 'disabled' : ''].filter(Boolean).join(' ')

const description = ({ id, description }: SettingText) =>
  description
    ? html`<span class="setting-description" id="${id}-text">${description}</span>`
    : nothing

/**
 * One row of a settings panel (docs/THEME_SYSTEM.md, "Settings rows"; styled by settingStyles in
 * shared-styles.ts): what it is on the left, its control on the right, which goes under the words where
 * there is no room beside them. `wide` always puts it under them, for a control that needs the width. `group` is
 * for a control of several parts, or a button with words of its own: the label names them all, and is for none of them.
 *
 * A function and not a component: a label has to be in the same shadow root as its control.
 */
export function renderSetting(
  text: SettingText,
  control: unknown,
  { wide = false, group = false }: { wide?: boolean; group?: boolean } = {}
) {
  return html`
    <div
      class=${classes(text, wide ? 'wide' : '')}
      role=${group ? 'group' : nothing}
      aria-labelledby=${group ? `${text.id}-label` : nothing}
    >
      <span class="setting-words">
        ${
          group
            ? html`<span class="setting-label" id="${text.id}-label">${text.label}</span>`
            : html`<label class="setting-label" for=${text.id}>${text.label}</label>`
        }
        ${description(text)}
      </span>
      <div class="setting-control">${control}</div>
    </div>
  `
}

/** An on/off setting: a checkbox, turned by a tap anywhere on the row. `change` is given the new value */
export function renderCheckboxSetting(
  text: SettingText,
  checked: boolean,
  change: (checked: boolean) => void
) {
  const { id, label } = text
  // Named by its label alone: the row is a label too, and would read the description out as part of the name
  return html`
    <label class=${classes(text, 'checkbox')} for=${id}>
      <span class="setting-words">
        <span class="setting-label" id="${id}-label">${label}</span>
        ${description(text)}
      </span>
      <input
        type="checkbox"
        id=${id}
        name=${id}
        aria-labelledby="${id}-label"
        aria-describedby=${text.description ? `${id}-text` : nothing}
        .checked=${checked}
        ?disabled=${text.disabled ?? false}
        @change=${(event: Event) => change((event.currentTarget as HTMLInputElement).checked)}
      />
    </label>
  `
}
