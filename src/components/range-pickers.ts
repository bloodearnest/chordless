import { html } from 'lit'
import { HIGHEST_OFFERED, LOWEST_OFFERED } from '../js/chart/chart-range.ts'
import { noteName } from '../js/chart/pitch.ts'
import type { NoteNames } from '../js/chart/transpose.ts'
import { t } from '../js/text.ts'

export function rangePickers(
  key: string,
  low: number,
  high: number,
  setLow: (note: number) => void,
  setHigh: (note: number) => void,
  names: NoteNames = 'scale'
) {
  const first = Math.min(LOWEST_OFFERED, low, high)
  const last = Math.max(HIGHEST_OFFERED, low, high)
  const notes = Array.from({ length: last - first + 1 }, (_, index) => first + index)
  const picker = (label: string, value: number, set: (midi: number) => void) => html`
      <label class="range-picker">
        ${label}
        <select @change=${(event: Event) => set(Number((event.target as HTMLSelectElement).value))}>
          ${notes.map(
            midi =>
              html`<option value=${midi} ?selected=${midi === value}>${noteName(midi, key, names)}</option>`
          )}
        </select>
      </label>
    `
  return html`${picker(t('import-range-lowest'), low, setLow)}${picker(t('import-range-highest'), high, setHigh)}`
}
