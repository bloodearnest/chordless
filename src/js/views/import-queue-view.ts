import { html } from 'lit'
import { t } from '../text.ts'
import '../../components/app-header.ts'
import '../../components/import-queue.ts'
import '../../components/import-steps.ts'
import { PageView } from './page-view.ts'

/** The songs waiting to be imported, and the ways to add to them (/import-queue), or the steps of one of them (/import-queue/<id>): docs/IMPORT_WIZARD.md */
export class ImportQueueView extends PageView {
  override render() {
    if (this.route && 'importId' in this.route) {
      return html`
        <app-header heading=${t('check-heading')}></app-header>
        <import-steps import-id=${this.route.importId}></import-steps>
      `
    }
    return html`
      <app-header heading=${t('menu-import')}></app-header>
      <import-queue></import-queue>
    `
  }
}
customElements.define('import-queue-view', ImportQueueView)

declare global {
  interface HTMLElementTagNameMap {
    'import-queue-view': ImportQueueView
  }
}
