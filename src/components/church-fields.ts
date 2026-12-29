import { css, html } from 'lit'
import type { ChurchDetails, ChurchInfo } from '../js/spaces/church-client.ts'
import { countryChoices, guessCountry } from '../js/spaces/countries.ts'
import { t } from '../js/text.ts'

/** Styles for the form `churchFields` makes: a label over its input, one to a line */
export const churchFieldStyles = css`
  .church-form { display: flex; flex-direction: column; gap: 0.75rem; }
  .church-form label { display: flex; flex-direction: column; gap: 0.25rem; }
  .church-form input,
  .church-form select {
    box-sizing: border-box;
    width: 100%;
    min-height: 2.75rem;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--border-color, #d5dbdb);
    border-radius: 4px;
    background: var(--bg-color, white);
    color: var(--text-color, #1a1a1a);
    font: inherit;
  }
  .church-form input:focus,
  .church-form select:focus {
    outline: 2px solid var(--focus-ring, #3498db);
    outline-offset: 1px;
  }
`

/** Every country, by name in the person's language, with the chosen one (or, for a new church, the one their browser suggests) selected */
function countryOptions(chosen: string) {
  return html`<option value="" ?selected=${!chosen} disabled>${t('church-console-country-choose')}</option>${countryChoices(
    navigator.language
  ).map(
    country =>
      html`<option value=${country.code} ?selected=${country.code === chosen}>${country.name}</option>`
  )}`
}

/** The fields of a church's details, filled from `church` (a new church starts blank, in the country the browser suggests) */
export function churchFields(church?: ChurchInfo) {
  return html`<label>${t('church-console-name')}<input name="name" required .value=${church?.name ?? ''}></label>
    <label>${t('church-console-country')}<select name="country" required>${countryOptions(church?.country ?? guessCountry(navigator.languages) ?? '')}</select></label>
    <label>${t('church-console-city')}<input name="city" required .value=${church?.city ?? ''}></label>
    <label>${t('church-console-postcode')}<input name="postcode" .value=${church?.postcode ?? ''}></label>
    <label>${t('church-console-licence')}<input name="ccliLicence" .value=${church?.ccliLicence ?? ''}></label>`
}

/** What was typed into `churchFields`, with the licences of the church it was for kept as they were */
export function readChurchDetails(form: HTMLFormElement, old?: ChurchInfo): ChurchDetails {
  const values = new FormData(form)
  return {
    name: String(values.get('name') ?? ''),
    country: String(values.get('country') ?? ''),
    city: String(values.get('city') ?? ''),
    postcode: String(values.get('postcode') ?? '') || null,
    ccliLicence: String(values.get('ccliLicence') ?? '') || null,
    licences: old?.licences ?? {},
  }
}
