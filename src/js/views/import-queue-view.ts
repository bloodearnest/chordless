import { html } from 'lit'
import { t } from '../text.ts'
import '../../components/app-header.ts'
import '../../components/import-queue.ts'
import { PageView } from './page-view.ts'

/** The songs waiting to be imported, and the ways to add to them (/import-queue, docs/IMPORT_WIZARD.md) */
export class ImportQueueView extends PageView {
  override render() {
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
