import { css, html, nothing } from 'lit'
import { t } from '../js/text.ts'

/** Who has what is changed in a popup: everyone, or the person alone; '' where there is nobody else (docs/THEME_SYSTEM.md, "Who a change is for") */
export type WhoHas = 'everyone' | 'you' | ''

/** For what shows `renderPopupHeading` */
export const popupHeadingStyles = css`
  .popup-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.25rem 1rem;
    padding: 0.25rem 0.25rem 0.6rem;
    font-size: var(--font-ui-small);
  }
  .popup-heading .who.everyone {
    border-bottom: 2px solid var(--header-everyone, #ff9f7a);
    color: var(--header-everyone, #ff9f7a);
  }
  .popup-heading .who.you {
    opacity: 0.8;
  }
`

/** Over a popup of the header's: what it is, and who has what is changed in it */
export const renderPopupHeading = (heading: string, who: WhoHas) => html`<div class="popup-heading">
  <span>${heading}</span>
  ${who ? html`<span class="who ${who}">${t(who === 'everyone' ? 'for-everyone' : 'for-just-you')}</span>` : nothing}
</div>`
