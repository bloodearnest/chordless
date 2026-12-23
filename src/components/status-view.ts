import { html, nothing } from 'lit'
import type { IconName } from '../js/icons.ts'

/** What a status shows: its colour, an icon, a word, and why */
export interface StatusShown {
  look: 'good' | 'warn' | 'bad' | 'none'
  icon: IconName
  label: string
  detail: string
}

/**
 * The markup of a status (styled by statusStyles in shared-styles.ts). `id` and `state` are for
 * tests and for finding it: state is set as data-state.
 */
export function renderStatus(
  shown: StatusShown,
  { id, state }: { id?: string; state?: string } = {}
) {
  return html`
    <div
      class="status"
      id=${id ?? ''}
      role="status"
      data-state=${state ?? ''}
      data-look=${shown.look}
    >
      <span class="status-badge"><app-icon name=${shown.icon} size="18"></app-icon></span>
      <span class="status-text">
        <span class="status-label">${shown.label}</span>
        <span class="status-detail">${shown.detail}</span>
      </span>
    </div>
  `
}

/**
 * A status as a settings row (setting-row.ts; it needs settingStyles too): what it is the state of, the
 * status, and on the right what can be done about it. `more` goes under them all.
 */
export function renderStatusRow(
  heading: unknown,
  shown: StatusShown & { state: string },
  { id, actions = nothing, more = nothing }: { id: string; actions?: unknown; more?: unknown }
) {
  return html`
    <div class="setting status-row">
      <div class="setting-words">
        <h4 class="setting-label">${heading}</h4>
        ${renderStatus(shown, { id, state: shown.state })}
      </div>
      ${actions === nothing ? nothing : html`<div class="setting-control actions">${actions}</div>`}
      ${more === nothing ? nothing : html`<div class="status-more">${more}</div>`}
    </div>
  `
}
