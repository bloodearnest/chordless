import { html } from 'lit'
import { t } from '../text.ts'
import '../../components/app-header.ts'
import '../../components/app-downloads-test.ts'
import { PageView } from './page-view.ts'

/** The Downloads test page: a trial of whether the app can see what was downloaded (docs/IMPORT_WIZARD.md) */
export class DownloadsTestView extends PageView {
  override render() {
    return html`
      <app-header heading=${t('downloads-test-page')}></app-header>
      <main class="home-content">
        <h2 style="margin: 2rem 1rem 1rem 1rem">${t('downloads-test-page')}</h2>
        <app-downloads-test id="app-downloads-test"></app-downloads-test>
      </main>
    `
  }
}
customElements.define('downloads-test-view', DownloadsTestView)

declare global {
  interface HTMLElementTagNameMap {
    'downloads-test-view': DownloadsTestView
  }
}
