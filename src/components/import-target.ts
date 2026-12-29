import { html, nothing } from 'lit'
import type { Space } from '../js/data-types.ts'
import { spaceTitle } from '../js/spaces/space-label.ts'
import { t } from '../js/text.ts'

/**
 * "Import into": which of the person's spaces (their Personal one, and their Teams) an import goes to, for the
 * song import and the setlist import from email. Shown only when there is a choice; it starts on the default
 * space (`importTargetOf`, default-space.ts), which the page chooses.
 */
export function renderImportTarget(options: {
  spaces: Space[]
  value: string
  disabled?: boolean
  choose: (spaceId: string) => unknown
}) {
  const { spaces, value, disabled = false, choose } = options
  if (spaces.length < 2) return nothing
  return html`
    <label class="space-picker">
      ${t('import-into')}
      <select
        class="space"
        .value=${value}
        ?disabled=${disabled}
        @change=${(event: Event) => choose((event.target as HTMLSelectElement).value)}
      >
        ${spaces.map(
          space => html`
            <option value=${space.id} ?selected=${space.id === value}>
              ${space.team ? t('import-space-team', { space: space.name }) : spaceTitle(space)}
            </option>
          `
        )}
      </select>
    </label>
  `
}
