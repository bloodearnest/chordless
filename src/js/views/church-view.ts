import { html } from 'lit'
import '../../components/app-header.ts'
import '../../components/church-page.ts'
import { t } from '../text.ts'
import { PageView } from './page-view.ts'

/** One church: its teams, its people and inviting someone (/account/church/<id>, docs/CHURCH_UI.md) */
export class ChurchView extends PageView {
  override render() {
    const churchId = this.route?.name === 'church' ? this.route.churchId : ''
    return html`<app-header heading=${t('page-church')}></app-header><main class="home-content"><church-page .churchId=${churchId}></church-page></main>`
  }
}
customElements.define('church-view', ChurchView)

declare global {
  interface HTMLElementTagNameMap {
    'church-view': ChurchView
  }
}
