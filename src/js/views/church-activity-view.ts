import { html } from 'lit'
import '../../components/app-header.ts'
import '../../components/church-activity.ts'
import { t } from '../text.ts'
import { PageView } from './page-view.ts'

/** What changed in a church's library, newest first (/account/church/<id>/activity, docs/LIBRARY_HISTORY.md) */
export class ChurchActivityView extends PageView {
  override render() {
    const churchId = this.route?.name === 'church-activity' ? this.route.churchId : ''
    return html`<app-header heading=${t('page-church-activity')}></app-header><main class="home-content"><church-activity .churchId=${churchId}></church-activity></main>`
  }
}
customElements.define('church-activity-view', ChurchActivityView)

declare global {
  interface HTMLElementTagNameMap {
    'church-activity-view': ChurchActivityView
  }
}
